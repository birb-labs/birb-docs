import { hashPassword } from './crypto';
import { ROOT_AVATAR } from './root-avatar';
import { BUILTIN_TEMPLATES } from './templates';
import type { Env } from './types';
import { now, uid } from './util';

let seeded: Promise<void> | null = null;

const run = async (db: D1Database) => {
  const root = await db.prepare("SELECT id FROM users WHERE role = 'root'").first();
  if (!root) {
    await db
      .prepare("INSERT INTO users (id, username, email, display_name, role, password_hash, must_change_password, avatar, created_at) VALUES (?, 'p4tit0z', 'vslima.2003@gmail.com', 'p4tit0z', 'root', ?, 1, ?, ?)")
      .bind(uid(), await hashPassword('admin123'), ROOT_AVATAR, now())
      .run();
  }
  await db.batch(
    BUILTIN_TEMPLATES.map((t) =>
      db
        .prepare('INSERT INTO templates (id, name, description, builtin, payload, created_at, kind) VALUES (?, ?, ?, 1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, payload = excluded.payload, kind = excluded.kind')
        .bind(t.id, t.name, t.description, JSON.stringify(t.payload), now(), t.kind ?? 'project'),
    ),
  );
};

export const ensureSeed = (env: Env) => {
  seeded ??= run(env.DB).catch((e) => {
    seeded = null;
    throw e;
  });
  return seeded;
};
