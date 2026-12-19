import type { ProjectRow } from './perm';
import type { User } from './types';
import { HttpError, now, slugify, uid } from './util';

export interface ItemRow {
  id: string;
  project_id: string;
  kind: 'page' | 'file';
  parent_id: string | null;
  slug: string;
  title: string;
  position: number;
  content: string;
  updated_by: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface TemplatePayload {
  pages: { slug: string; title: string; parent?: string; content: string }[];
  files: { path: string; content: string }[];
  theme_css?: string;
}

const versionStmt = (db: D1Database, item: Pick<ItemRow, 'id' | 'project_id' | 'parent_id' | 'slug' | 'title' | 'position' | 'content'>, deleted: boolean, author: string | null, message: string, at: number) =>
  db
    .prepare('INSERT INTO item_versions (item_id, project_id, parent_id, slug, title, position, content, deleted, author_id, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(item.id, item.project_id, item.parent_id, item.slug, item.title, item.position, item.content, deleted ? 1 : 0, author, message, at);

const touchProject = (db: D1Database, projectId: string, at: number) => db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(at, projectId);

export const uniqueProjectSlug = async (db: D1Database, base: string) => {
  const root = slugify(base);
  let slug = root;
  for (let i = 2; await db.prepare('SELECT 1 FROM projects WHERE slug = ?').bind(slug).first(); i++) slug = `${root}-${i}`;
  return slug;
};

const uniqueItemSlug = async (db: D1Database, projectId: string, kind: string, base: string, ignoreId?: string) => {
  const root = kind === 'file' ? base : slugify(base);
  let slug = root;
  for (let i = 2; ; i++) {
    const hit = await db.prepare('SELECT id FROM items WHERE project_id = ? AND kind = ? AND slug = ? AND deleted_at IS NULL').bind(projectId, kind, slug).first<{ id: string }>();
    if (!hit || hit.id === ignoreId) return slug;
    slug = `${root}-${i}`;
  }
};

export const listItems = async (db: D1Database, projectId: string, withContent = false) => {
  const cols = withContent ? '*' : 'id, project_id, kind, parent_id, slug, title, position, updated_by, created_at, updated_at, deleted_at';
  const rows = await db.prepare(`SELECT ${cols} FROM items WHERE project_id = ? AND deleted_at IS NULL ORDER BY kind, position, title`).bind(projectId).all<ItemRow>();
  return rows.results;
};

export const getItem = async (db: D1Database, projectId: string, idOrSlug: string, kind?: 'page' | 'file') => {
  const item = await db
    .prepare(`SELECT * FROM items WHERE project_id = ? AND deleted_at IS NULL AND (id = ? OR slug = ?) ${kind ? 'AND kind = ?' : ''} ORDER BY (id = ?) DESC LIMIT 1`)
    .bind(...(kind ? [projectId, idOrSlug, idOrSlug, kind, idOrSlug] : [projectId, idOrSlug, idOrSlug, idOrSlug]))
    .first<ItemRow>();
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
};

export interface SaveInput {
  id?: string;
  kind?: 'page' | 'file';
  parent_id?: string | null;
  slug?: string;
  title?: string;
  position?: number;
  content?: string;
  message?: string;
}

export const saveItem = async (db: D1Database, user: User, project: ProjectRow, input: SaveInput) => {
  const at = now();
  if (input.id) {
    const cur = await db.prepare('SELECT * FROM items WHERE id = ? AND project_id = ? AND deleted_at IS NULL').bind(input.id, project.id).first<ItemRow>();
    if (!cur) throw new HttpError(404, 'Item not found');
    const next = {
      ...cur,
      parent_id: input.parent_id === undefined ? cur.parent_id : input.parent_id,
      title: input.title ?? cur.title,
      position: input.position ?? cur.position,
      content: input.content ?? cur.content,
      slug: input.slug !== undefined ? await uniqueItemSlug(db, project.id, cur.kind, input.slug, cur.id) : cur.slug,
    };
    if (next.parent_id === cur.id) throw new HttpError(400, 'A page cannot be its own parent');
    const same = next.parent_id === cur.parent_id && next.title === cur.title && next.position === cur.position && next.content === cur.content && next.slug === cur.slug;
    if (same) return cur;
    await db.batch([
      db.prepare('UPDATE items SET parent_id = ?, slug = ?, title = ?, position = ?, content = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(next.parent_id, next.slug, next.title, next.position, next.content, user.id, at, cur.id),
      versionStmt(db, next, false, user.id, input.message ?? '', at),
      touchProject(db, project.id, at),
    ]);
    return { ...next, updated_at: at, updated_by: user.id };
  }
  const kind = input.kind ?? 'page';
  const title = (input.title ?? '').trim();
  if (!title) throw new HttpError(400, 'A title is required');
  const slug = await uniqueItemSlug(db, project.id, kind, input.slug ?? title);
  const max = await db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM items WHERE project_id = ? AND kind = ? AND deleted_at IS NULL').bind(project.id, kind).first<{ p: number }>();
  const item: ItemRow = {
    id: uid(),
    project_id: project.id,
    kind,
    parent_id: input.parent_id ?? null,
    slug,
    title,
    position: input.position ?? max?.p ?? 0,
    content: input.content ?? '',
    updated_by: user.id,
    created_at: at,
    updated_at: at,
    deleted_at: null,
  };
  await db.batch([
    db.prepare('INSERT INTO items (id, project_id, kind, parent_id, slug, title, position, content, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(item.id, item.project_id, item.kind, item.parent_id, item.slug, item.title, item.position, item.content, user.id, at, at),
    versionStmt(db, item, false, user.id, input.message ?? 'Created', at),
    touchProject(db, project.id, at),
  ]);
  return item;
};

export const deleteItem = async (db: D1Database, user: User, project: ProjectRow, id: string) => {
  const cur = await db.prepare('SELECT * FROM items WHERE id = ? AND project_id = ? AND deleted_at IS NULL').bind(id, project.id).first<ItemRow>();
  if (!cur) throw new HttpError(404, 'Item not found');
  const at = now();
  const kids = await db.prepare('SELECT * FROM items WHERE parent_id = ? AND deleted_at IS NULL').bind(id).all<ItemRow>();
  await db.batch([
    ...kids.results.flatMap((k) => [
      db.prepare('UPDATE items SET parent_id = ?, updated_at = ? WHERE id = ?').bind(cur.parent_id, at, k.id),
      versionStmt(db, { ...k, parent_id: cur.parent_id }, false, user.id, 'Moved after parent deletion', at),
    ]),
    db.prepare('UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(at, at, id),
    versionStmt(db, cur, true, user.id, 'Deleted', at),
    touchProject(db, project.id, at),
  ]);
};

export const itemHistory = async (db: D1Database, itemId: string, limit = 100) => {
  const rows = await db
    .prepare('SELECT v.id, v.title, v.slug, v.deleted, v.message, v.created_at, v.author_id, u.username AS author FROM item_versions v LEFT JOIN users u ON u.id = v.author_id WHERE v.item_id = ? ORDER BY v.id DESC LIMIT ?')
    .bind(itemId, limit)
    .all();
  return rows.results;
};

export const projectHistory = async (db: D1Database, projectId: string, limit = 200) => {
  const rows = await db
    .prepare('SELECT v.id, v.item_id, v.title, v.slug, v.deleted, v.message, v.created_at, u.username AS author FROM item_versions v LEFT JOIN users u ON u.id = v.author_id WHERE v.project_id = ? ORDER BY v.id DESC LIMIT ?')
    .bind(projectId, limit)
    .all();
  return rows.results;
};

export const getVersion = async (db: D1Database, projectId: string, versionId: number) => {
  const v = await db.prepare('SELECT * FROM item_versions WHERE id = ? AND project_id = ?').bind(versionId, projectId).first<Record<string, unknown> & { item_id: string; content: string; title: string }>();
  if (!v) throw new HttpError(404, 'Version not found');
  return v;
};

export const restoreItemVersion = async (db: D1Database, user: User, project: ProjectRow, versionId: number) => {
  const v = await getVersion(db, project.id, versionId);
  const cur = await db.prepare('SELECT * FROM items WHERE id = ? AND project_id = ?').bind(v.item_id, project.id).first<ItemRow>();
  if (!cur) throw new HttpError(404, 'Item not found');
  const at = now();
  const slug = await uniqueItemSlug(db, project.id, cur.kind, v.slug as string, cur.id);
  const next = { ...cur, parent_id: v.parent_id as string | null, slug, title: v.title, position: v.position as number, content: v.content };
  await db.batch([
    db.prepare('UPDATE items SET parent_id = ?, slug = ?, title = ?, position = ?, content = ?, deleted_at = NULL, updated_by = ?, updated_at = ? WHERE id = ?').bind(next.parent_id, next.slug, next.title, next.position, next.content, user.id, at, cur.id),
    versionStmt(db, next, false, user.id, `Restored version ${versionId}`, at),
    touchProject(db, project.id, at),
  ]);
  return next;
};

export const restoreProjectTo = async (db: D1Database, user: User, project: ProjectRow, ts: number) => {
  const items = await db.prepare('SELECT * FROM items WHERE project_id = ?').bind(project.id).all<ItemRow>();
  const at = now();
  const stmts: D1PreparedStatement[] = [];
  let changed = 0;
  for (const cur of items.results) {
    const v = await db
      .prepare('SELECT * FROM item_versions WHERE item_id = ? AND created_at <= ? ORDER BY id DESC LIMIT 1')
      .bind(cur.id, ts)
      .first<{ parent_id: string | null; slug: string; title: string; position: number; content: string; deleted: number }>();
    const shouldExist = !!v && !v.deleted;
    const exists = cur.deleted_at === null;
    if (!shouldExist && exists) {
      stmts.push(db.prepare('UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(at, at, cur.id), versionStmt(db, cur, true, user.id, `Project restored to ${new Date(ts).toISOString()}`, at));
      changed++;
    } else if (shouldExist && v) {
      const differs = !exists || v.parent_id !== cur.parent_id || v.slug !== cur.slug || v.title !== cur.title || v.position !== cur.position || v.content !== cur.content;
      if (!differs) continue;
      const next = { ...cur, parent_id: v.parent_id, slug: v.slug, title: v.title, position: v.position, content: v.content };
      stmts.push(db.prepare('UPDATE items SET parent_id = ?, slug = ?, title = ?, position = ?, content = ?, deleted_at = NULL, updated_by = ?, updated_at = ? WHERE id = ?').bind(next.parent_id, next.slug, next.title, next.position, next.content, user.id, at, cur.id), versionStmt(db, next, false, user.id, `Project restored to ${new Date(ts).toISOString()}`, at));
      changed++;
    }
  }
  if (stmts.length) await db.batch([...stmts, touchProject(db, project.id, at)]);
  return changed;
};

export const applyTemplate = async (db: D1Database, user: User, project: ProjectRow, payload: TemplatePayload) => {
  const idBySlug = new Map<string, string>();
  for (const p of payload.pages) {
    const item = await saveItem(db, user, project, { kind: 'page', title: p.title, slug: p.slug, content: p.content, parent_id: p.parent ? (idBySlug.get(p.parent) ?? null) : null, message: 'From template' });
    idBySlug.set(p.slug, item.id);
  }
  for (const f of payload.files) await saveItem(db, user, project, { kind: 'file', title: f.path.split('/').pop() ?? f.path, slug: f.path, content: f.content, message: 'From template' });
  if (payload.theme_css) await db.prepare('UPDATE projects SET theme_css = ? WHERE id = ?').bind(payload.theme_css, project.id).run();
};

export const exportTemplate = async (db: D1Database, projectId: string): Promise<TemplatePayload> => {
  const items = await listItems(db, projectId, true);
  const slugOf = new Map(items.map((i) => [i.id, i.slug]));
  const project = await db.prepare('SELECT theme_css FROM projects WHERE id = ?').bind(projectId).first<{ theme_css: string }>();
  return {
    pages: items.filter((i) => i.kind === 'page').map((i) => ({ slug: i.slug, title: i.title, parent: i.parent_id ? slugOf.get(i.parent_id) : undefined, content: i.content })),
    files: items.filter((i) => i.kind === 'file').map((i) => ({ path: i.slug, content: i.content })),
    theme_css: project?.theme_css || undefined,
  };
};

export const KINDS = ['project', 'tech', 'device', 'third_party'];

export const createProject = async (
  db: D1Database,
  user: User,
  input: { name: string; slug?: string; description?: string; group_id?: string | null; category_ids?: string[]; template_id?: string; kind?: string },
) => {
  const name = (input.name ?? '').trim();
  if (!name) throw new HttpError(400, 'A name is required');
  const at = now();
  const id = uid();
  const slug = await uniqueProjectSlug(db, input.slug ?? name);
  await db.batch([
    db.prepare('INSERT INTO projects (id, slug, name, description, group_id, template_id, kind, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, slug, name, input.description ?? '', input.group_id ?? null, input.template_id ?? null, KINDS.includes(input.kind ?? '') ? input.kind : 'project', user.id, at, at),
    ...(input.category_ids ?? []).map((cid) => db.prepare('INSERT OR IGNORE INTO project_categories (project_id, category_id) VALUES (?, ?)').bind(id, cid)),
  ]);
  const project = (await db.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<ProjectRow>())!;
  if (input.template_id) {
    const t = await db.prepare('SELECT payload FROM templates WHERE id = ?').bind(input.template_id).first<{ payload: string }>();
    if (t) await applyTemplate(db, user, project, JSON.parse(t.payload));
  }
  return project;
};
