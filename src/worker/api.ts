import { publicSettings } from './admin';
import { Hono } from 'hono';
import { accessibleProjects, loadProject, requireRole, roleAllows, type ProjectRow } from './perm';
import { requireAuth } from './session';
import {
  applyTemplate,
  createProject,
  deleteItem,
  exportTemplate,
  getItem,
  getVersion,
  itemHistory,
  listItems,
  projectHistory,
  restoreItemVersion,
  restoreProjectTo,
  saveItem,
  type SaveInput,
} from './store';
import type { AppEnv } from './types';
import { HttpError, now, randomToken, uid } from './util';

export const api = new Hono<AppEnv>();
api.use('*', requireAuth);

const MAX_CONTENT = 400_000;
const checkContent = (s?: string) => {
  if (s !== undefined && s.length > MAX_CONTENT) throw new HttpError(413, 'Content is too large');
};

api.get('/meta', async (c) => {
  const db = c.env.DB;
  const [groups, categories, templates] = await Promise.all([
    db.prepare('SELECT id, name, parent_id, position FROM project_groups ORDER BY position, name').all(),
    db.prepare('SELECT id, name, color FROM categories ORDER BY name').all(),
    db.prepare('SELECT id, name, description, builtin FROM templates ORDER BY builtin DESC, name').all(),
  ]);
  return c.json({ groups: groups.results, categories: categories.results, templates: templates.results, settings: await publicSettings(db) });
});

api.get('/projects', async (c) => {
  const user = c.get('user');
  const access = await accessibleProjects(c.env.DB, user);
  const rows = await c.env.DB.prepare(
    `SELECT p.id, p.slug, p.name, p.description, p.group_id, p.archived, p.repo_url, p.logo IS NOT NULL AS has_logo, p.banner IS NOT NULL AS has_banner, p.share_token IS NOT NULL AS shared, p.updated_at,
       (SELECT COUNT(*) FROM items i WHERE i.project_id = p.id AND i.kind = 'page' AND i.deleted_at IS NULL) AS pages
     FROM projects p ORDER BY p.name`,
  ).all<{ id: string }>();
  const cats = await c.env.DB.prepare('SELECT project_id, category_id FROM project_categories').all<{ project_id: string; category_id: string }>();
  const byProject = new Map<string, string[]>();
  for (const r of cats.results) byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), r.category_id]);
  const visible = rows.results.filter((p) => access === 'all' || access.has(p.id));
  return c.json(visible.map((p) => ({ ...p, category_ids: byProject.get(p.id) ?? [] })));
});

api.post('/projects', async (c) => {
  const user = c.get('user');
  requireRole(user, 'admin');
  const b = await c.req.json<Parameters<typeof createProject>[2]>();
  const project = await createProject(c.env.DB, user, b);
  const access = await accessibleProjects(c.env.DB, user);
  if (access !== 'all') await c.env.DB.prepare('INSERT OR IGNORE INTO grants (id, subject_type, subject_id, target_type, target_id) VALUES (?, ?, ?, ?, ?)').bind(uid(), 'user', user.id, 'project', project.id).run();
  return c.json(project, 201);
});

api.get('/projects/:p', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  const [items, cats] = await Promise.all([
    listItems(c.env.DB, project.id),
    c.env.DB.prepare('SELECT category_id FROM project_categories WHERE project_id = ?').bind(project.id).all<{ category_id: string }>(),
  ]);
  const user = c.get('user');
  const { share_token, logo, banner, ...rest } = project;
  return c.json({
    ...rest,
    has_logo: !!logo,
    has_banner: !!banner,
    category_ids: cats.results.map((r) => r.category_id),
    items,
    can: { write: roleAllows(user, 'write'), manage: roleAllows(user, 'manage') },
    share_token: roleAllows(user, 'manage') ? share_token : null,
  });
});

api.patch('/projects/:p', async (c) => {
  const user = c.get('user');
  const project = await loadProject(c.env.DB, user, c.req.param('p'), 'manage');
  const b = await c.req.json<Partial<ProjectRow> & { category_ids?: string[] }>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  const set = (col: string, v: unknown) => (sets.push(`${col} = ?`), vals.push(v));
  if (typeof b.name === 'string' && b.name.trim()) set('name', b.name.trim());
  if (typeof b.description === 'string') set('description', b.description.slice(0, 500));
  if (b.group_id !== undefined) set('group_id', b.group_id || null);
  if (typeof b.archived === 'number') set('archived', b.archived ? 1 : 0);
  if (typeof b.repo_url === 'string') {
    const url = b.repo_url.trim();
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new HttpError(400, 'The repository link must start with https://');
    set('repo_url', url.slice(0, 300));
  }
  for (const [key, max] of [['logo', 200_000], ['banner', 700_000]] as const) {
    const v = b[key];
    if (v === null) set(key, null);
    else if (typeof v === 'string') {
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > max) throw new HttpError(400, `Invalid ${key} image`);
      set(key, v);
    }
  }
  if (typeof b.theme_css === 'string') {
    if (b.theme_css.length > 60_000) throw new HttpError(413, 'Theme CSS is too large');
    set('theme_css', b.theme_css);
  }
  if (b.theme_mode && ['auto', 'light', 'dark'].includes(b.theme_mode)) set('theme_mode', b.theme_mode);
  if (typeof b.slug === 'string' && b.slug !== project.slug) {
    if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(b.slug)) throw new HttpError(400, 'Invalid slug');
    if (await c.env.DB.prepare('SELECT 1 FROM projects WHERE slug = ? AND id <> ?').bind(b.slug, project.id).first()) throw new HttpError(409, 'Slug already in use');
    set('slug', b.slug);
  }
  const stmts: D1PreparedStatement[] = [];
  if (sets.length) stmts.push(c.env.DB.prepare(`UPDATE projects SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, now(), project.id));
  if (b.category_ids) {
    stmts.push(c.env.DB.prepare('DELETE FROM project_categories WHERE project_id = ?').bind(project.id));
    for (const cid of b.category_ids) stmts.push(c.env.DB.prepare('INSERT OR IGNORE INTO project_categories (project_id, category_id) VALUES (?, ?)').bind(project.id, cid));
  }
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

api.delete('/projects/:p', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'manage');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM comments WHERE project_id = ?').bind(project.id),
    c.env.DB.prepare("DELETE FROM grants WHERE target_type = 'project' AND target_id = ?").bind(project.id),
    c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(project.id),
  ]);
  return c.json({ ok: true });
});

const sendImage = (value: string | null) => {
  const m = value?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!m) throw new HttpError(404, 'No image');
  const bin = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': m[1], 'cache-control': 'private, max-age=86400' } });
};

api.get('/projects/:p/logo', async (c) => sendImage((await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read')).logo));
api.get('/projects/:p/banner', async (c) => sendImage((await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read')).banner));

api.post('/projects/:p/share', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'manage');
  const { enabled, rotate } = await c.req.json<{ enabled: boolean; rotate?: boolean }>();
  const token = enabled ? (rotate || !project.share_token ? randomToken(24) : project.share_token) : null;
  await c.env.DB.prepare('UPDATE projects SET share_token = ?, shared_at = ? WHERE id = ?').bind(token, token ? now() : null, project.id).run();
  return c.json({ share_token: token });
});

api.get('/projects/:p/items/:i', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  return c.json(await getItem(c.env.DB, project.id, c.req.param('i')));
});

api.post('/projects/:p/items', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'write');
  const b = await c.req.json<SaveInput>();
  checkContent(b.content);
  return c.json(await saveItem(c.env.DB, c.get('user'), project, { ...b, id: undefined }), 201);
});

api.patch('/projects/:p/items/:i', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'write');
  const b = await c.req.json<SaveInput>();
  checkContent(b.content);
  const cur = await getItem(c.env.DB, project.id, c.req.param('i'));
  return c.json(await saveItem(c.env.DB, c.get('user'), project, { ...b, id: cur.id }));
});

api.delete('/projects/:p/items/:i', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'write');
  const cur = await getItem(c.env.DB, project.id, c.req.param('i'));
  await deleteItem(c.env.DB, c.get('user'), project, cur.id);
  return c.json({ ok: true });
});

api.get('/projects/:p/items/:i/history', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  const cur = await getItem(c.env.DB, project.id, c.req.param('i'));
  return c.json(await itemHistory(c.env.DB, cur.id));
});

api.get('/projects/:p/versions/:v', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  return c.json(await getVersion(c.env.DB, project.id, Number(c.req.param('v'))));
});

api.post('/projects/:p/versions/:v/restore', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'write');
  return c.json(await restoreItemVersion(c.env.DB, c.get('user'), project, Number(c.req.param('v'))));
});

api.get('/projects/:p/history', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  return c.json(await projectHistory(c.env.DB, project.id));
});

api.post('/projects/:p/restore', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'write');
  const { timestamp } = await c.req.json<{ timestamp: number }>();
  if (!Number.isFinite(timestamp)) throw new HttpError(400, 'A timestamp is required');
  return c.json({ changed: await restoreProjectTo(c.env.DB, c.get('user'), project, timestamp) });
});

api.get('/projects/:p/comments', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'read');
  const item = c.req.query('item');
  const rows = await c.env.DB.prepare(
    `SELECT c.*, u.username, u.display_name, u.avatar FROM comments c JOIN users u ON u.id = c.author_id
     WHERE c.project_id = ? ${item ? 'AND c.item_id = ?' : ''} ORDER BY c.created_at`,
  )
    .bind(...(item ? [project.id, item] : [project.id]))
    .all();
  return c.json(rows.results);
});

api.post('/projects/:p/comments', async (c) => {
  const user = c.get('user');
  const project = await loadProject(c.env.DB, user, c.req.param('p'), 'write');
  const b = await c.req.json<{ item_id: string; body: string; anchor?: unknown; parent_id?: string }>();
  const body = (b.body ?? '').trim();
  if (!body || body.length > 4000) throw new HttpError(400, 'Write a comment up to 4000 characters');
  const item = await c.env.DB.prepare('SELECT id FROM items WHERE id = ? AND project_id = ?').bind(b.item_id, project.id).first();
  if (!item) throw new HttpError(404, 'Item not found');
  const id = uid();
  await c.env.DB.prepare('INSERT INTO comments (id, project_id, item_id, parent_id, author_id, body, anchor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, project.id, b.item_id, b.parent_id ?? null, user.id, body, b.anchor ? JSON.stringify(b.anchor).slice(0, 2000) : null, now())
    .run();
  return c.json({ id }, 201);
});

api.patch('/projects/:p/comments/:id', async (c) => {
  const user = c.get('user');
  const project = await loadProject(c.env.DB, user, c.req.param('p'), 'write');
  const row = await c.env.DB.prepare('SELECT author_id FROM comments WHERE id = ? AND project_id = ?').bind(c.req.param('id'), project.id).first<{ author_id: string }>();
  if (!row) throw new HttpError(404, 'Comment not found');
  const b = await c.req.json<{ body?: string; resolved?: boolean }>();
  if (typeof b.body === 'string') {
    if (row.author_id !== user.id) throw new HttpError(403, 'Only the author can edit a comment');
    await c.env.DB.prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ?').bind(b.body.trim().slice(0, 4000), now(), c.req.param('id')).run();
  }
  if (typeof b.resolved === 'boolean') await c.env.DB.prepare('UPDATE comments SET resolved = ? WHERE id = ?').bind(b.resolved ? 1 : 0, c.req.param('id')).run();
  return c.json({ ok: true });
});

api.delete('/projects/:p/comments/:id', async (c) => {
  const user = c.get('user');
  const project = await loadProject(c.env.DB, user, c.req.param('p'), 'write');
  const row = await c.env.DB.prepare('SELECT author_id FROM comments WHERE id = ? AND project_id = ?').bind(c.req.param('id'), project.id).first<{ author_id: string }>();
  if (!row) throw new HttpError(404, 'Comment not found');
  if (row.author_id !== user.id && !roleAllows(user, 'manage')) throw new HttpError(403, 'Only the author or an admin can delete a comment');
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM comments WHERE parent_id = ?').bind(c.req.param('id')), c.env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(c.req.param('id'))]);
  return c.json({ ok: true });
});

export const searchProjects = async (db: D1Database, user: AppEnv['Variables']['user'], q: string, limit = 30) => {
  const term = q.trim();
  if (term.length < 2) return [];
  const access = await accessibleProjects(db, user);
  const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await db
    .prepare(
      `SELECT i.id, i.title, i.slug, i.kind, i.project_id, p.slug AS project_slug, p.name AS project_name,
         substr(i.content, MAX(1, instr(lower(i.content), lower(?)) - 60), 180) AS snippet
       FROM items i JOIN projects p ON p.id = i.project_id
       WHERE i.deleted_at IS NULL AND (i.title LIKE ? ESCAPE '\\' OR i.content LIKE ? ESCAPE '\\') ORDER BY (i.title LIKE ? ESCAPE '\\') DESC, i.updated_at DESC LIMIT 200`,
    )
    .bind(term, like, like, like)
    .all<{ project_id: string }>();
  return rows.results.filter((r) => access === 'all' || access.has(r.project_id)).slice(0, limit);
};

api.get('/search', async (c) => c.json(await searchProjects(c.env.DB, c.get('user'), c.req.query('q') ?? '')));

api.get('/templates', async (c) => {
  const rows = await c.env.DB.prepare('SELECT id, name, description, builtin, payload FROM templates ORDER BY builtin DESC, name').all<{ payload: string }>();
  return c.json(rows.results.map((r) => ({ ...r, payload: undefined, pages: JSON.parse(r.payload).pages.length, files: JSON.parse(r.payload).files.length })));
});

api.post('/templates', async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ project: string; name: string; description?: string }>();
  const project = await loadProject(c.env.DB, user, b.project, 'manage');
  const id = uid();
  await c.env.DB.prepare('INSERT INTO templates (id, name, description, builtin, payload, created_at) VALUES (?, ?, ?, 0, ?, ?)')
    .bind(id, (b.name ?? '').trim().slice(0, 80) || project.name, b.description ?? '', JSON.stringify(await exportTemplate(c.env.DB, project.id)), now())
    .run();
  return c.json({ id }, 201);
});

api.delete('/templates/:id', async (c) => {
  requireRole(c.get('user'), 'admin');
  await c.env.DB.prepare('DELETE FROM templates WHERE id = ? AND builtin = 0').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

api.post('/projects/:p/apply-template', async (c) => {
  const project = await loadProject(c.env.DB, c.get('user'), c.req.param('p'), 'manage');
  const { template_id } = await c.req.json<{ template_id: string }>();
  const t = await c.env.DB.prepare('SELECT payload FROM templates WHERE id = ?').bind(template_id).first<{ payload: string }>();
  if (!t) throw new HttpError(404, 'Template not found');
  await applyTemplate(c.env.DB, c.get('user'), project, JSON.parse(t.payload));
  return c.json({ ok: true });
});

export const publicApi = new Hono<AppEnv>();
publicApi.get('/:token/:img{logo|banner}', async (c) => {
  const project = await c.env.DB.prepare('SELECT logo, banner FROM projects WHERE share_token = ?').bind(c.req.param('token')).first<{ logo: string | null; banner: string | null }>();
  if (!project) throw new HttpError(404, 'This link is not available');
  return sendImage(c.req.param('img') === 'logo' ? project.logo : project.banner);
});

publicApi.get('/:token', async (c) => {
  const project = await c.env.DB.prepare('SELECT * FROM projects WHERE share_token = ?').bind(c.req.param('token')).first<ProjectRow>();
  if (!project) throw new HttpError(404, 'This link is not available');
  const items = await listItems(c.env.DB, project.id, true);
  return c.json({
    project: { name: project.name, description: project.description, repo_url: project.repo_url, has_logo: !!project.logo, has_banner: !!project.banner, theme_css: project.theme_css, theme_mode: project.theme_mode, updated_at: project.updated_at },
    items: items.map(({ id, kind, parent_id, slug, title, position, content, updated_at }) => ({ id, kind, parent_id, slug, title, position, content, updated_at })),
  });
});
