import type { Role, User } from './types';
import { HttpError } from './util';

export const RANK: Record<Role, number> = { reader: 1, editor: 2, admin: 3, root: 4 };

export type Level = 'read' | 'write' | 'manage';
const NEEDED: Record<Level, number> = { read: 1, write: 2, manage: 3 };

export interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  group_id: string | null;
  theme_css: string;
  theme_mode: string;
  template_id: string | null;
  share_token: string | null;
  shared_at: number | null;
  archived: number;
  repo_url: string;
  logo: string | null;
  banner: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

export const accessibleProjects = async (db: D1Database, user: User): Promise<'all' | Set<string>> => {
  if (user.role === 'root') return 'all';
  const groups = await db.prepare('SELECT group_id FROM user_group_members WHERE user_id = ?').bind(user.id).all<{ group_id: string }>();
  const subjects = [`user:${user.id}`, ...groups.results.map((g) => `group:${g.group_id}`)];
  const marks = subjects.map(() => '?').join(',');
  const grants = await db
    .prepare(`SELECT target_type, target_id FROM grants WHERE subject_type || ':' || subject_id IN (${marks})`)
    .bind(...subjects)
    .all<{ target_type: string; target_id: string }>();
  if (grants.results.some((g) => g.target_type === 'all')) return 'all';

  const projects = new Set<string>();
  const pgroups = new Set<string>();
  const cats: string[] = [];
  for (const g of grants.results) {
    if (g.target_type === 'project') projects.add(g.target_id);
    else if (g.target_type === 'pgroup') pgroups.add(g.target_id);
    else if (g.target_type === 'category') cats.push(g.target_id);
  }

  if (pgroups.size) {
    const all = await db.prepare('SELECT id, parent_id FROM project_groups').all<{ id: string; parent_id: string | null }>();
    const children = new Map<string, string[]>();
    for (const g of all.results) if (g.parent_id) children.set(g.parent_id, [...(children.get(g.parent_id) ?? []), g.id]);
    const stack = [...pgroups];
    while (stack.length) {
      const id = stack.pop()!;
      for (const child of children.get(id) ?? []) if (!pgroups.has(child)) (pgroups.add(child), stack.push(child));
    }
    const m = [...pgroups].map(() => '?').join(',');
    const rows = await db.prepare(`SELECT id FROM projects WHERE group_id IN (${m})`).bind(...pgroups).all<{ id: string }>();
    for (const r of rows.results) projects.add(r.id);
  }
  if (cats.length) {
    const m = cats.map(() => '?').join(',');
    const rows = await db.prepare(`SELECT project_id FROM project_categories WHERE category_id IN (${m})`).bind(...cats).all<{ project_id: string }>();
    for (const r of rows.results) projects.add(r.project_id);
  }
  return projects;
};

export const roleAllows = (user: User, level: Level) => RANK[user.role] >= NEEDED[level];

export const loadProject = async (db: D1Database, user: User, idOrSlug: string, level: Level): Promise<ProjectRow> => {
  const project = await db.prepare('SELECT * FROM projects WHERE id = ? OR slug = ?').bind(idOrSlug, idOrSlug).first<ProjectRow>();
  if (!project) throw new HttpError(404, 'Project not found');
  const access = await accessibleProjects(db, user);
  if (access !== 'all' && !access.has(project.id)) throw new HttpError(404, 'Project not found');
  if (!roleAllows(user, level)) throw new HttpError(403, 'Your role does not allow this action');
  return project;
};

export const requireRole = (user: User, min: Role) => {
  if (RANK[user.role] < RANK[min]) throw new HttpError(403, 'Your role does not allow this action');
};
