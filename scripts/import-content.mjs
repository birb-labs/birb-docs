import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const [dir] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'https://docs.birblabs.com';
const token = process.env.DOCS_TOKEN;
if (!dir || !token) {
  console.error('Usage: DOCS_TOKEN=bd_... node scripts/import-content.mjs <content-dir> [BASE_URL env]');
  process.exit(1);
}

const call = async (method, path, body) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.error ?? ''}`);
  return data;
};

const meta = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
const existing = (await call('GET', '/projects')).find((p) => p.slug === meta.slug);
const project = existing ?? (await call('POST', '/projects', { name: meta.name, slug: meta.slug, description: meta.description, template_id: meta.template ?? 'tpl-blank' }));
const detail = await call('GET', `/projects/${project.id}`);
const patch = { description: meta.description };
if (meta.theme_css !== undefined) Object.assign(patch, { theme_css: meta.theme_css, theme_mode: meta.theme_mode ?? 'auto' });
if (meta.repo_url !== undefined) patch.repo_url = meta.repo_url;
for (const key of ['logo', 'banner']) {
  if (!meta[`${key}_file`]) continue;
  const file = meta[`${key}_file`];
  const type = file.endsWith('.webp') ? 'webp' : file.endsWith('.png') ? 'png' : 'jpeg';
  patch[key] = `data:image/${type};base64,${(await readFile(join(dir, file))).toString('base64')}`;
}
await call('PATCH', `/projects/${project.id}`, patch);

const byKey = new Map(detail.items.map((i) => [`${i.kind}:${i.slug}`, i]));
const upsert = async (kind, slug, title, content, position, parentSlug) => {
  const parent = parentSlug ? byKey.get(`page:${parentSlug}`) : null;
  const found = byKey.get(`${kind}:${slug}`);
  const body = { kind, slug, title, content, position, parent_id: parent?.id ?? null, message: 'Import' };
  const item = found ? await call('PATCH', `/projects/${project.id}/items/${found.id}`, body) : await call('POST', `/projects/${project.id}/items`, body);
  byKey.set(`${kind}:${item.slug}`, item);
};

const files = (await readdir(dir)).filter((f) => f.endsWith('.md')).sort();
for (const [i, f] of files.entries()) {
  const text = await readFile(join(dir, f), 'utf8');
  const title = text.match(/^# (.+)$/m)?.[1] ?? f;
  const slug = f.replace(/^\d+-/, '').replace(/\.md$/, '');
  const parent = text.match(/^<!-- parent: (.+) -->/)?.[1];
  await upsert('page', slug, title, text.replace(/^<!-- parent: .+ -->\n/, ''), i, parent);
  console.log('page', slug);
}
console.log(`${base}/p/${project.slug ?? meta.slug}`);
