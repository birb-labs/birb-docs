import { Hono } from 'hono';
import { searchProjects } from './api';
import { accessibleProjects, loadProject, roleAllows } from './perm';
import { resolveUser } from './session';
import { createProject, deleteItem, getItem, itemHistory, listItems, projectHistory, restoreItemVersion, saveItem } from './store';
import type { AppEnv, User } from './types';
import { HttpError, now, randomToken, uid } from './util';

type Args = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  run: (db: D1Database, user: User, args: Args) => Promise<unknown>;
}

const str = (v: unknown, name: string) => {
  if (typeof v !== 'string' || !v) throw new HttpError(400, `"${name}" is required`);
  return v;
};
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });
const S = (description: string) => ({ type: 'string', description });

const TOOLS: Tool[] = [
  {
    name: 'list_projects',
    description: 'List the projects you can access, optionally filtered by a text query.',
    schema: obj({ query: S('Text to look for in the name or description') }),
    run: async (db, user, a) => {
      const access = await accessibleProjects(db, user);
      const rows = await db.prepare('SELECT id, slug, name, description, kind, group_id, updated_at FROM projects ORDER BY name').all<{ id: string; name: string; description: string }>();
      const q = typeof a.query === 'string' ? a.query.toLowerCase() : '';
      return rows.results.filter((p) => (access === 'all' || access.has(p.id)) && (!q || `${p.name} ${p.description}`.toLowerCase().includes(q)));
    },
  },
  {
    name: 'get_project',
    description: 'Show a project: settings, pages tree and starter files (without content).',
    schema: obj({ project: S('Project slug or id') }, ['project']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'read');
      return { id: p.id, slug: p.slug, name: p.name, description: p.description, shared: !!p.share_token, items: await listItems(db, p.id) };
    },
  },
  {
    name: 'create_project',
    description: 'Create a project (admins only). Optionally start from a template id.',
    schema: obj({ name: S('Project name'), description: S('Short description'), template_id: S('Template id from list_templates'), kind: S('Section: project, tech, device or third_party') }, ['name']),
    run: async (db, user, a) => {
      if (!roleAllows(user, 'manage')) throw new HttpError(403, 'Only admins can create projects');
      const p = await createProject(db, user, { name: str(a.name, 'name'), description: a.description as string | undefined, template_id: a.template_id as string | undefined, kind: a.kind as string | undefined });
      if ((await accessibleProjects(db, user)) !== 'all') await db.prepare('INSERT OR IGNORE INTO grants (id, subject_type, subject_id, target_type, target_id) VALUES (?, ?, ?, ?, ?)').bind(uid(), 'user', user.id, 'project', p.id).run();
      return { id: p.id, slug: p.slug };
    },
  },
  {
    name: 'list_templates',
    description: 'List project templates.',
    schema: obj({}),
    run: async (db) => (await db.prepare('SELECT id, name, description FROM templates ORDER BY name').all()).results,
  },
  {
    name: 'read_item',
    description: 'Read a page (Markdown) or a starter file by slug, path or id.',
    schema: obj({ project: S('Project slug or id'), item: S('Page slug, file path or item id') }, ['project', 'item']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'read');
      const i = await getItem(db, p.id, str(a.item, 'item'));
      return { id: i.id, kind: i.kind, slug: i.slug, title: i.title, parent_id: i.parent_id, updated_at: i.updated_at, content: i.content };
    },
  },
  {
    name: 'write_item',
    description: 'Create or update a page or file (editors and admins). If an item with this slug exists it is updated, otherwise it is created. Every write is kept in the history.',
    schema: obj(
      {
        project: S('Project slug or id'),
        slug: S('Page slug or file path; identifies the item'),
        title: S('Title (pages)'),
        content: S('Full Markdown or file content'),
        kind: { type: 'string', enum: ['page', 'file'] },
        parent: S('Slug of the parent page'),
        message: S('Short note stored in the history'),
      },
      ['project', 'slug', 'content'],
    ),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'write');
      const slug = str(a.slug, 'slug');
      const kind = (a.kind as 'page' | 'file') ?? 'page';
      const content = typeof a.content === 'string' ? a.content : '';
      if (content.length > 400_000) throw new HttpError(413, 'Content is too large');
      const existing = await db.prepare("SELECT id FROM items WHERE project_id = ? AND kind = ? AND slug = ? AND deleted_at IS NULL").bind(p.id, kind, slug).first<{ id: string }>();
      const parent = typeof a.parent === 'string' && a.parent ? (await getItem(db, p.id, a.parent, 'page')).id : undefined;
      const item = await saveItem(db, user, p, {
        id: existing?.id,
        kind,
        slug: existing ? undefined : slug,
        title: (a.title as string | undefined) ?? (existing ? undefined : slug),
        content,
        parent_id: parent,
        message: (a.message as string | undefined) ?? 'Edited through MCP',
      });
      return { id: item.id, slug: item.slug, created: !existing };
    },
  },
  {
    name: 'delete_item',
    description: 'Delete a page or file (recoverable from the history).',
    schema: obj({ project: S('Project slug or id'), item: S('Page slug, file path or item id') }, ['project', 'item']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'write');
      await deleteItem(db, user, p, (await getItem(db, p.id, str(a.item, 'item'))).id);
      return { ok: true };
    },
  },
  {
    name: 'list_history',
    description: 'List versions of one item, or of the whole project when item is omitted.',
    schema: obj({ project: S('Project slug or id'), item: S('Optional item to filter by') }, ['project']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'read');
      return a.item ? itemHistory(db, (await getItem(db, p.id, str(a.item, 'item'))).id) : projectHistory(db, p.id, 100);
    },
  },
  {
    name: 'restore_version',
    description: 'Restore an item to a previous version id (creates a new version).',
    schema: obj({ project: S('Project slug or id'), version_id: { type: 'number' } }, ['project', 'version_id']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'write');
      const v = await restoreItemVersion(db, user, p, Number(a.version_id));
      return { id: v.id, slug: v.slug };
    },
  },
  {
    name: 'search',
    description: 'Search titles and content across the projects you can access.',
    schema: obj({ query: S('Text to search for (2 characters or more)') }, ['query']),
    run: (db, user, a) => searchProjects(db, user, str(a.query, 'query')),
  },
  {
    name: 'list_comments',
    description: 'List comments of a project, optionally for one item.',
    schema: obj({ project: S('Project slug or id'), item: S('Optional item slug or id') }, ['project']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'read');
      const itemId = a.item ? (await getItem(db, p.id, str(a.item, 'item'))).id : null;
      const rows = await db.prepare(`SELECT c.id, c.item_id, c.parent_id, u.username AS author, c.body, c.anchor, c.resolved, c.created_at FROM comments c JOIN users u ON u.id = c.author_id WHERE c.project_id = ? ${itemId ? 'AND c.item_id = ?' : ''} ORDER BY c.created_at`).bind(...(itemId ? [p.id, itemId] : [p.id])).all();
      return rows.results;
    },
  },
  {
    name: 'add_comment',
    description: 'Comment on an item, optionally anchored to a quoted passage (editors and admins).',
    schema: obj({ project: S('Project slug or id'), item: S('Item slug or id'), body: S('Comment text'), quote: S('Exact passage the comment refers to'), parent_id: S('Reply to this comment id') }, ['project', 'item', 'body']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'write');
      const i = await getItem(db, p.id, str(a.item, 'item'));
      const id = uid();
      await db.prepare('INSERT INTO comments (id, project_id, item_id, parent_id, author_id, body, anchor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, p.id, i.id, (a.parent_id as string) ?? null, user.id, str(a.body, 'body').slice(0, 4000), a.quote ? JSON.stringify({ quote: String(a.quote).slice(0, 500) }) : null, now()).run();
      return { id };
    },
  },
  {
    name: 'set_project_theme',
    description: 'Replace the custom CSS theme of a project (admins only).',
    schema: obj({ project: S('Project slug or id'), css: S('CSS applied inside the project container') }, ['project', 'css']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'manage');
      await db.prepare('UPDATE projects SET theme_css = ?, updated_at = ? WHERE id = ?').bind(str(a.css, 'css').slice(0, 60_000), now(), p.id).run();
      return { ok: true };
    },
  },
  {
    name: 'publish_project',
    description: 'Turn the public share link of a project on or off (admins only). Returns the link path.',
    schema: obj({ project: S('Project slug or id'), enabled: { type: 'boolean' } }, ['project', 'enabled']),
    run: async (db, user, a) => {
      const p = await loadProject(db, user, str(a.project, 'project'), 'manage');
      const token = a.enabled ? (p.share_token ?? randomToken(24)) : null;
      await db.prepare('UPDATE projects SET share_token = ?, shared_at = ? WHERE id = ?').bind(token, token ? now() : null, p.id).run();
      return { share_path: token ? `/share/${token}` : null };
    },
  },
];

export const mcp = new Hono<AppEnv>();

mcp.get('/', (c) => c.json({ error: 'Use POST with JSON-RPC' }, 405, { Allow: 'POST' }));

mcp.post('/', async (c) => {
  const user = await resolveUser(c);
  if (!user || user.via !== 'token') {
    return c.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'A personal access token is required (Authorization: Bearer ...)' } }, 401, { 'WWW-Authenticate': 'Bearer realm="birb-docs"' });
  }
  const msg = (await c.req.json().catch(() => null)) as { jsonrpc?: string; id?: unknown; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: Args } } | null;
  if (!msg || msg.jsonrpc !== '2.0') return c.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }, 400);
  if (msg.id === undefined) return c.body(null, 202);
  const reply = (result: unknown) => c.json({ jsonrpc: '2.0', id: msg.id, result });
  const error = (code: number, message: string) => c.json({ jsonrpc: '2.0', id: msg.id, error: { code, message } });

  switch (msg.method) {
    case 'initialize':
      return reply({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'birb-docs', version: '0.1.0' }, instructions: 'Read and edit the documentation projects you have access to. Pages are Markdown.' });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return error(-32602, 'Unknown tool');
      try {
        const out = await tool.run(c.env.DB, user, msg.params?.arguments ?? {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
      } catch (e) {
        const text = e instanceof HttpError ? e.message : 'Internal error';
        return reply({ isError: true, content: [{ type: 'text', text }] });
      }
    }
    default:
      return error(-32601, 'Method not found');
  }
});
