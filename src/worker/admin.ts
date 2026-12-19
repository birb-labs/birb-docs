import { KINDS } from './store';
import { Hono } from 'hono';
import { hashPassword } from './crypto';
import { RANK, accessibleProjects, requireRole } from './perm';
import { requireAuth } from './session';
import type { AppEnv, Role, User } from './types';
import { HttpError, now, uid } from './util';

export const admin = new Hono<AppEnv>();
admin.use('*', requireAuth);

const isGlobal = async (db: D1Database, user: User) => (await accessibleProjects(db, user)) === 'all';
const requireGlobal = async (db: D1Database, user: User) => {
  requireRole(user, 'admin');
  if (!(await isGlobal(db, user))) throw new HttpError(403, 'This needs access to every project');
};

const USER_FIELDS = 'id, username, email, display_name, role, disabled, totp_enabled, avatar, created_at, last_login_at, google_sub IS NOT NULL AS google';

admin.get('/users', async (c) => {
  requireRole(c.get('user'), 'admin');
  const [users, members, grants] = await Promise.all([
    c.env.DB.prepare(`SELECT ${USER_FIELDS} FROM users ORDER BY CASE role WHEN 'root' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, username`).all(),
    c.env.DB.prepare('SELECT group_id, user_id FROM user_group_members').all<{ group_id: string; user_id: string }>(),
    c.env.DB.prepare("SELECT id, subject_id, target_type, target_id FROM grants WHERE subject_type = 'user'").all<{ id: string; subject_id: string; target_type: string; target_id: string }>(),
  ]);
  return c.json(
    users.results.map((u) => ({
      ...u,
      group_ids: members.results.filter((m) => m.user_id === u.id).map((m) => m.group_id),
      grants: grants.results.filter((g) => g.subject_id === u.id),
    })),
  );
});

const creatable = (actor: User, role: Role) => (actor.role === 'root' ? role !== 'root' : role === 'editor' || role === 'reader');

admin.post('/users', async (c) => {
  const actor = c.get('user');
  requireRole(actor, 'admin');
  const b = await c.req.json<{ username: string; email: string; display_name?: string; role: Role; password: string }>();
  if (!creatable(actor, b.role)) throw new HttpError(403, 'You cannot create a user with that role');
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(b.username ?? '')) throw new HttpError(400, 'Username: 3 to 32 letters, digits, dot, dash or underscore');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email ?? '')) throw new HttpError(400, 'Invalid email');
  if (!b.password || b.password.length < 10) throw new HttpError(400, 'The password needs at least 10 characters');
  const id = uid();
  try {
    await c.env.DB.prepare('INSERT INTO users (id, username, email, display_name, role, password_hash, must_change_password, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
      .bind(id, b.username.trim(), b.email.trim().toLowerCase(), (b.display_name ?? '').trim(), b.role, await hashPassword(b.password), actor.id, now())
      .run();
  } catch {
    throw new HttpError(409, 'Username or email already in use');
  }
  return c.json({ id }, 201);
});

const loadTarget = async (c: { env: AppEnv['Bindings'] }, actor: User, id: string) => {
  requireRole(actor, 'admin');
  const t = await c.env.DB.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first<{ id: string; role: Role }>();
  if (!t) throw new HttpError(404, 'User not found');
  if (t.role === 'root') throw new HttpError(403, 'The root user can only be changed by itself');
  if (actor.role !== 'root' && RANK[t.role] >= RANK.admin) throw new HttpError(403, 'Only root can manage admins');
  return t;
};

admin.patch('/users/:id', async (c) => {
  const actor = c.get('user');
  const target = await loadTarget(c, actor, c.req.param('id'));
  const b = await c.req.json<{ role?: Role; disabled?: boolean; display_name?: string; password?: string; email?: string }>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.role) {
    if (!creatable(actor, b.role)) throw new HttpError(403, 'You cannot give that role');
    sets.push('role = ?');
    vals.push(b.role);
  }
  if (typeof b.disabled === 'boolean') (sets.push('disabled = ?'), vals.push(b.disabled ? 1 : 0));
  if (typeof b.display_name === 'string') (sets.push('display_name = ?'), vals.push(b.display_name.trim().slice(0, 80)));
  if (typeof b.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) (sets.push('email = ?'), vals.push(b.email.trim().toLowerCase()));
  if (b.password) {
    if (b.password.length < 10) throw new HttpError(400, 'The password needs at least 10 characters');
    sets.push('password_hash = ?', 'must_change_password = 1');
    vals.push(await hashPassword(b.password));
  }
  if (!sets.length) return c.json({ ok: true });
  const stmts = [c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, target.id)];
  if (b.password || b.disabled) stmts.push(c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

admin.delete('/users/:id', async (c) => {
  const actor = c.get('user');
  const target = await loadTarget(c, actor, c.req.param('id'));
  if (target.id === actor.id) throw new HttpError(400, 'You cannot delete yourself');
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM grants WHERE subject_type = 'user' AND subject_id = ?").bind(target.id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(target.id),
  ]);
  return c.json({ ok: true });
});

admin.post('/users/:id/reset-mfa', async (c) => {
  const target = await loadTarget(c, c.get('user'), c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').bind(target.id),
    c.env.DB.prepare('DELETE FROM passkeys WHERE user_id = ?').bind(target.id),
    c.env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(target.id),
  ]);
  return c.json({ ok: true });
});

admin.get('/groups', async (c) => {
  requireRole(c.get('user'), 'admin');
  const [groups, members, grants] = await Promise.all([
    c.env.DB.prepare('SELECT id, name, description FROM user_groups ORDER BY name').all(),
    c.env.DB.prepare('SELECT group_id, user_id FROM user_group_members').all<{ group_id: string; user_id: string }>(),
    c.env.DB.prepare("SELECT id, subject_id, target_type, target_id FROM grants WHERE subject_type = 'group'").all<{ id: string; subject_id: string; target_type: string; target_id: string }>(),
  ]);
  return c.json(
    groups.results.map((g) => ({
      ...g,
      user_ids: members.results.filter((m) => m.group_id === (g as { id: string }).id).map((m) => m.user_id),
      grants: grants.results.filter((x) => x.subject_id === (g as { id: string }).id),
    })),
  );
});

admin.post('/groups', async (c) => {
  requireRole(c.get('user'), 'admin');
  const b = await c.req.json<{ name: string; description?: string }>();
  if (!(b.name ?? '').trim()) throw new HttpError(400, 'A name is required');
  const id = uid();
  try {
    await c.env.DB.prepare('INSERT INTO user_groups (id, name, description) VALUES (?, ?, ?)').bind(id, b.name.trim(), b.description ?? '').run();
  } catch {
    throw new HttpError(409, 'That group already exists');
  }
  return c.json({ id }, 201);
});

admin.put('/groups/:id/members', async (c) => {
  requireRole(c.get('user'), 'admin');
  const { user_ids } = await c.req.json<{ user_ids: string[] }>();
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM user_group_members WHERE group_id = ?').bind(id),
    ...user_ids.map((u) => c.env.DB.prepare('INSERT OR IGNORE INTO user_group_members (group_id, user_id) VALUES (?, ?)').bind(id, u)),
  ]);
  return c.json({ ok: true });
});

admin.delete('/groups/:id', async (c) => {
  requireRole(c.get('user'), 'admin');
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM grants WHERE subject_type = 'group' AND subject_id = ?").bind(id),
    c.env.DB.prepare('DELETE FROM user_groups WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

const projectsOfTarget = async (db: D1Database, type: string, id: string): Promise<string[]> => {
  if (type === 'project') return [id];
  if (type === 'category') return (await db.prepare('SELECT project_id FROM project_categories WHERE category_id = ?').bind(id).all<{ project_id: string }>()).results.map((r) => r.project_id);
  const all = await db.prepare('SELECT id, parent_id FROM project_groups').all<{ id: string; parent_id: string | null }>();
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of all.results) if (g.parent_id && ids.has(g.parent_id) && !ids.has(g.id)) (ids.add(g.id), (grew = true));
  }
  const m = [...ids].map(() => '?').join(',');
  return (await db.prepare(`SELECT id FROM projects WHERE group_id IN (${m})`).bind(...ids).all<{ id: string }>()).results.map((r) => r.id);
};

admin.post('/grants', async (c) => {
  const actor = c.get('user');
  requireRole(actor, 'admin');
  const b = await c.req.json<{ subject_type: 'user' | 'group'; subject_id: string; target_type: 'all' | 'project' | 'pgroup' | 'category'; target_id?: string }>();
  const access = await accessibleProjects(c.env.DB, actor);
  if (access !== 'all') {
    if (b.target_type === 'all') throw new HttpError(403, 'Only users with access to every project can grant it');
    const covered = await projectsOfTarget(c.env.DB, b.target_type, b.target_id ?? '');
    if (covered.some((p) => !access.has(p))) throw new HttpError(403, 'You can only grant access to projects you can access');
  }
  if (b.subject_type === 'user') {
    const u = await c.env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(b.subject_id).first<{ role: Role }>();
    if (u?.role === 'root') throw new HttpError(400, 'Root already has access to everything');
  }
  await c.env.DB.prepare('INSERT OR IGNORE INTO grants (id, subject_type, subject_id, target_type, target_id) VALUES (?, ?, ?, ?, ?)')
    .bind(uid(), b.subject_type, b.subject_id, b.target_type, b.target_type === 'all' ? '' : (b.target_id ?? ''))
    .run();
  return c.json({ ok: true }, 201);
});

admin.delete('/grants/:id', async (c) => {
  const actor = c.get('user');
  requireRole(actor, 'admin');
  const g = await c.env.DB.prepare('SELECT target_type, target_id FROM grants WHERE id = ?').bind(c.req.param('id')).first<{ target_type: string; target_id: string }>();
  if (!g) return c.json({ ok: true });
  const access = await accessibleProjects(c.env.DB, actor);
  if (access !== 'all') {
    if (g.target_type === 'all') throw new HttpError(403, 'Only users with access to every project can remove it');
    const covered = await projectsOfTarget(c.env.DB, g.target_type, g.target_id);
    if (covered.some((p) => !access.has(p))) throw new HttpError(403, 'You can only change access to projects you can access');
  }
  await c.env.DB.prepare('DELETE FROM grants WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

admin.post('/project-groups', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const b = await c.req.json<{ name: string; parent_id?: string | null; kind?: string }>();
  if (!(b.name ?? '').trim()) throw new HttpError(400, 'A name is required');
  const id = uid();
  await c.env.DB.prepare('INSERT INTO project_groups (id, name, parent_id, position, kind) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM project_groups), ?)').bind(id, b.name.trim(), b.parent_id ?? null, KINDS.includes(b.kind ?? '') ? b.kind : 'project').run();
  return c.json({ id }, 201);
});

admin.patch('/project-groups/:id', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const b = await c.req.json<{ name?: string; parent_id?: string | null }>();
  const id = c.req.param('id');
  if (b.parent_id) {
    for (let cur: string | null = b.parent_id; cur; ) {
      if (cur === id) throw new HttpError(400, 'A group cannot be moved inside itself');
      cur = (await c.env.DB.prepare('SELECT parent_id FROM project_groups WHERE id = ?').bind(cur).first<{ parent_id: string | null }>())?.parent_id ?? null;
    }
  }
  if (b.name?.trim()) await c.env.DB.prepare('UPDATE project_groups SET name = ? WHERE id = ?').bind(b.name.trim(), id).run();
  if (b.parent_id !== undefined) await c.env.DB.prepare('UPDATE project_groups SET parent_id = ? WHERE id = ?').bind(b.parent_id, id).run();
  return c.json({ ok: true });
});

admin.delete('/project-groups/:id', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE projects SET group_id = NULL WHERE group_id = ?').bind(id),
    c.env.DB.prepare("DELETE FROM grants WHERE target_type = 'pgroup' AND target_id = ?").bind(id),
    c.env.DB.prepare('DELETE FROM project_groups WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

admin.post('/categories', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const b = await c.req.json<{ name: string; color?: string; kind?: string }>();
  if (!(b.name ?? '').trim()) throw new HttpError(400, 'A name is required');
  const id = uid();
  try {
    await c.env.DB.prepare('INSERT INTO categories (id, name, color, kind) VALUES (?, ?, ?, ?)').bind(id, b.name.trim(), /^#[0-9a-f]{6}$/i.test(b.color ?? '') ? b.color : '#6b7280', KINDS.includes(b.kind ?? '') ? b.kind : 'project').run();
  } catch {
    throw new HttpError(409, 'That category already exists');
  }
  return c.json({ id }, 201);
});

admin.patch('/categories/:id', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const b = await c.req.json<{ name?: string; color?: string }>();
  if (b.name?.trim()) await c.env.DB.prepare('UPDATE categories SET name = ? WHERE id = ?').bind(b.name.trim(), c.req.param('id')).run();
  if (b.color && /^#[0-9a-f]{6}$/i.test(b.color)) await c.env.DB.prepare('UPDATE categories SET color = ? WHERE id = ?').bind(b.color, c.req.param('id')).run();
  return c.json({ ok: true });
});

admin.delete('/categories/:id', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM grants WHERE target_type = 'category' AND target_id = ?").bind(id),
    c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

admin.get('/settings', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const rows = await c.env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  return c.json(Object.fromEntries(rows.results.map((r) => [r.key, r.value])));
});

admin.put('/settings', async (c) => {
  await requireGlobal(c.env.DB, c.get('user'));
  const b = await c.req.json<Record<string, string>>();
  const allowed = ['site_name', 'default_theme_css'];
  const stmts = Object.entries(b)
    .filter(([k, v]) => allowed.includes(k) && typeof v === 'string' && v.length < 60_000)
    .map(([k, v]) => c.env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v));
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

export const publicSettings = async (db: D1Database) => {
  const rows = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  return Object.fromEntries(rows.results.map((r) => [r.key, r.value]));
};
