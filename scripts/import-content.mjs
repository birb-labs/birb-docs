import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const [dir] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'https://docs.birblabs.com';
const token = process.env.DOCS_TOKEN;
if (!dir || !token) {
  console.error('Usage: DOCS_TOKEN=bd_... [BASE_URL=...] node scripts/import-content.mjs <project-dir | directory-of-projects>');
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

const exists = (p) => stat(p).then(() => true, () => false);
let organization = await call('GET', '/meta');

const ensureGroup = async (kind, pathText) => {
  let parent = null;
  for (const name of pathText.split('/').map((x) => x.trim()).filter(Boolean)) {
    let g = organization.groups.find((x) => x.kind === kind && x.name === name && (x.parent_id ?? null) === parent);
    if (!g) {
      const { id } = await call('POST', '/admin/project-groups', { name, parent_id: parent, kind });
      organization = await call('GET', '/meta');
      g = { id };
    }
    parent = g.id;
  }
  return parent;
};

const ensureCategory = async (kind, name) => {
  let c = organization.categories.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!c) {
    const { id } = await call('POST', '/admin/categories', { name, kind });
    organization = await call('GET', '/meta');
    c = { id };
  }
  return c.id;
};

const importProject = async (pdir) => {
  const meta = JSON.parse(await readFile(join(pdir, 'project.json'), 'utf8'));
  const kind = meta.kind ?? 'project';
  const existing = (await call('GET', '/projects')).find((p) => p.slug === meta.slug);
  const project = existing ?? (await call('POST', '/projects', { name: meta.name, slug: meta.slug, description: meta.description, template_id: meta.template, kind }));
  const detail = await call('GET', `/projects/${project.id}`);

  const patch = { description: meta.description, name: meta.name };
  if (meta.theme_css !== undefined) Object.assign(patch, { theme_css: meta.theme_css, theme_mode: meta.theme_mode ?? 'auto' });
  if (meta.repo_url !== undefined) patch.repo_url = meta.repo_url;
  if (meta.group) patch.group_id = await ensureGroup(kind, meta.group);
  if (meta.categories) { patch.category_ids = []; for (const c of meta.categories) patch.category_ids.push(await ensureCategory(kind, c)); }
  const logoFile = meta.logo_file ?? ((await exists(join(pdir, 'logo.webp'))) ? 'logo.webp' : null);
  if (logoFile) {
    const type = logoFile.endsWith('.webp') ? 'webp' : logoFile.endsWith('.png') ? 'png' : 'jpeg';
    patch.logo = `data:image/${type};base64,${(await readFile(join(pdir, logoFile))).toString('base64')}`;
  }
  await call('PATCH', `/projects/${project.id}`, patch);

  const byKey = new Map(detail.items.map((i) => [`${i.kind}:${i.slug}`, i]));
  const upsert = async (slug, title, content, position, parentSlug) => {
    const parent = parentSlug ? byKey.get(`page:${parentSlug}`) : null;
    const found = byKey.get(`page:${slug}`);
    const body = { kind: 'page', slug, title, content, position, parent_id: parent?.id ?? null, message: 'Import' };
    const item = found ? await call('PATCH', `/projects/${project.id}/items/${found.id}`, body) : await call('POST', `/projects/${project.id}/items`, body);
    byKey.set(`page:${item.slug}`, item);
  };

  const files = (await readdir(pdir)).filter((f) => f.endsWith('.md')).sort();
  for (const [i, f] of files.entries()) {
    const text = await readFile(join(pdir, f), 'utf8');
    const title = text.match(/^# (.+)$/m)?.[1] ?? f;
    const slug = f.replace(/^\d+-/, '').replace(/\.md$/, '');
    const parent = text.match(/^<!-- parent: (.+) -->/)?.[1];
    await upsert(slug, title, text.replace(/^<!-- parent: .+ -->\n/, ''), i, parent);
  }
  console.log(`${meta.slug}: ${files.length} pages`);
};

if (await exists(join(dir, 'project.json'))) await importProject(dir);
else for (const d of (await readdir(dir)).sort()) if (await exists(join(dir, d, 'project.json'))) await importProject(join(dir, d));
