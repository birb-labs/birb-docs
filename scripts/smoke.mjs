import { createHmac } from 'node:crypto';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const ROOT_PASSWORD = process.env.ROOT_PASSWORD ?? 'admin123';
let failures = 0;

const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures++;
};

class Client {
  jar = '';
  token = null;
  async call(method, path, body) {
    const headers = { 'content-type': 'application/json', 'x-requested-with': 'birb-docs' };
    if (this.jar) headers.cookie = this.jar;
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(';');
      const [name] = pair.split('=');
      const rest = this.jar.split('; ').filter((x) => x && !x.startsWith(`${name}=`));
      this.jar = [...rest, pair].join('; ');
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data };
  }
}

const base32 = (s) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    value = (value << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) (out.push((value >>> (bits - 8)) & 255), (bits -= 8));
  }
  return Buffer.from(out);
};
const totp = (secret, offset = 0) => {
  const counter = Math.floor(Date.now() / 30000) + offset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', base32(secret)).update(buf).digest();
  const o = mac[mac.length - 1] & 15;
  const n = ((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
};

const run = Date.now().toString(36);
const root = new Client();

// Authentication
let r = await root.call('GET', '/api/me');
check('anonymous request is rejected', r.status === 401);
r = await root.call('POST', '/api/auth/login', { identifier: 'p4tit0z', password: 'wrong-password' });
check('wrong password is rejected', r.status === 401);
r = await root.call('POST', '/api/auth/login', { identifier: 'vslima.2003@gmail.com', password: ROOT_PASSWORD });
check('root logs in by email', r.status === 200 && r.data?.ok, JSON.stringify(r.data));
r = await root.call('GET', '/api/me');
check('root profile has avatar and role', r.data?.user?.role === 'root' && !!r.data?.user?.avatar);
check('root must change the initial password', r.data?.user?.must_change_password === 1);

// Root protection
r = await root.call('GET', '/api/admin/users');
const rootId = r.data.find((u) => u.role === 'root').id;
r = await root.call('DELETE', `/api/admin/users/${rootId}`);
check('root cannot be deleted through the API', r.status === 403);
r = await root.call('PATCH', `/api/admin/users/${rootId}`, { role: 'reader' });
check('root role cannot be changed', r.status === 403);

// Users and roles
const mk = async (role) => {
  const username = `${role}-${run}`;
  const res = await root.call('POST', '/api/admin/users', { username, email: `${username}@example.com`, role, password: 'correct-horse-battery' });
  const c = new Client();
  const login = await c.call('POST', '/api/auth/login', { identifier: username, password: 'correct-horse-battery' });
  return { id: res.data?.id, c, ok: res.status === 201 && login.status === 200, username };
};
const admin = await mk('admin');
const editor = await mk('editor');
const reader = await mk('reader');
check('root creates admin, editor and reader', admin.ok && editor.ok && reader.ok);
r = await admin.c.call('POST', '/api/admin/users', { username: `x-${run}`, email: `x-${run}@example.com`, role: 'admin', password: 'correct-horse-battery' });
check('an admin cannot create another admin', r.status === 403);
r = await editor.c.call('GET', '/api/admin/users');
check('an editor cannot list users', r.status === 403);

// Projects and access
r = await root.call('POST', '/api/projects', { name: `Smoke ${run}`, template_id: 'tpl-software' });
const project = r.data;
check('root creates a project from a template', r.status === 201 && !!project?.slug);
r = await root.call('GET', `/api/projects/${project.slug}`);
check('template pages were created', r.data?.items?.filter((i) => i.kind === 'page').length === 4, JSON.stringify(r.data?.items?.length));
const pages = r.data.items.filter((i) => i.kind === 'page');
r = await editor.c.call('GET', `/api/projects/${project.slug}`);
check('an editor without a grant does not see the project', r.status === 404);
r = await editor.c.call('GET', '/api/projects');
check('project list hides inaccessible projects', !r.data.some((p) => p.id === project.id));

r = await root.call('POST', '/api/admin/groups', { name: `team-${run}` });
const groupId = r.data.id;
await root.call('PUT', `/api/admin/groups/${groupId}/members`, { user_ids: [editor.id, reader.id] });
r = await root.call('POST', '/api/admin/grants', { subject_type: 'group', subject_id: groupId, target_type: 'project', target_id: project.id });
check('a grant is created for a user group', r.status === 201);
r = await editor.c.call('GET', `/api/projects/${project.slug}`);
check('group members now see the project', r.status === 200);
r = await reader.c.call('PATCH', `/api/projects/${project.slug}/items/${pages[0].id}`, { content: '# changed' });
check('a reader cannot edit', r.status === 403);
r = await reader.c.call('GET', `/api/projects/${project.slug}/items/${pages[0].id}`);
check('a reader can read', r.status === 200);
r = await editor.c.call('PATCH', `/api/projects/${project.slug}`, { theme_css: 'body{color:red}' });
check('an editor cannot change the project theme', r.status === 403);

// Editing and history
const pid = pages[0].id;
await editor.c.call('PATCH', `/api/projects/${project.slug}/items/${pid}`, { content: '# Version A\n' });
const tA = Date.now();
await new Promise((res) => setTimeout(res, 20));
await editor.c.call('PATCH', `/api/projects/${project.slug}/items/${pid}`, { content: '# Version B\n' });
r = await editor.c.call('GET', `/api/projects/${project.slug}/items/${pid}/history`);
check('every save creates a version', r.data.length >= 3, String(r.data?.length));
const versionA = r.data.find((v) => v.message === '' && v.id).id;
const old = r.data[r.data.length - 2];
r = await editor.c.call('POST', `/api/projects/${project.slug}/versions/${old.id}/restore`);
check('an item can be restored to an older version', r.status === 200);
r = await editor.c.call('GET', `/api/projects/${project.slug}/items/${pid}`);
check('restored content is the old content', typeof r.data?.content === 'string' && r.data.content.startsWith('# Version A'), r.data?.content);
await editor.c.call('DELETE', `/api/projects/${project.slug}/items/${pages[1].id}`);
r = await editor.c.call('POST', `/api/projects/${project.slug}/restore`, { timestamp: tA });
check('the whole project can be restored to a point in time', r.status === 200 && r.data.changed >= 1, JSON.stringify(r.data));
r = await editor.c.call('GET', `/api/projects/${project.slug}`);
check('a deleted page came back after the project restore', r.data.items.some((i) => i.id === pages[1].id));
void versionA;

// Comments
r = await editor.c.call('POST', `/api/projects/${project.slug}/comments`, { item_id: pid, body: 'Check this', anchor: { quote: 'Version A', block: 0 } });
check('an editor can comment with an anchor', r.status === 201);
r = await reader.c.call('POST', `/api/projects/${project.slug}/comments`, { item_id: pid, body: 'Hi' });
check('a reader cannot comment', r.status === 403);
r = await reader.c.call('GET', `/api/projects/${project.slug}/comments?item=${pid}`);
check('a reader can read comments', r.status === 200 && r.data.length === 1 && r.data[0].anchor.includes('Version A'));

// Publishing
r = await editor.c.call('POST', `/api/projects/${project.slug}/share`, { enabled: true });
check('an editor cannot publish', r.status === 403);
r = await admin.c.call('POST', `/api/projects/${project.slug}/share`, { enabled: true });
check('an admin without access cannot publish', r.status === 404);
r = await root.call('POST', `/api/projects/${project.slug}/share`, { enabled: true });
const share = r.data.share_token;
check('root publishes a project', r.status === 200 && !!share);
r = await new Client().call('GET', `/api/public/${share}`);
check('anyone with the link can read it', r.status === 200 && r.data.items.length >= 4);
await root.call('POST', `/api/projects/${project.slug}/share`, { enabled: false });
r = await new Client().call('GET', `/api/public/${share}`);
check('unpublishing disables the link', r.status === 404);

// MFA
const mfaUser = await mk('editor');
r = await mfaUser.c.call('POST', '/api/me/totp/setup');
const secret = r.data.secret;
r = await mfaUser.c.call('POST', '/api/me/totp/enable', { code: '000000' });
check('a wrong TOTP code does not enable MFA', r.status === 400);
r = await mfaUser.c.call('POST', '/api/me/totp/enable', { code: totp(secret) });
const codes = r.data?.recoveryCodes ?? [];
check('TOTP enabled and 10 recovery codes issued', r.status === 200 && codes.length === 10);
const again = new Client();
r = await again.call('POST', '/api/auth/login', { identifier: mfaUser.username, password: 'correct-horse-battery' });
check('login now asks for a second factor', !!r.data?.mfa?.ticket && !again.jar.includes('bd_session'));
const ticket = r.data.mfa.ticket;
r = await again.call('POST', '/api/auth/login/mfa', { ticket, code: '123456' });
check('a wrong second factor is rejected', r.status === 401);
r = await again.call('POST', '/api/auth/login/mfa', { ticket, code: totp(secret) });
check('the right TOTP code completes the login', r.status === 200 && r.data.ok);
const viaRecovery = new Client();
r = await viaRecovery.call('POST', '/api/auth/login', { identifier: mfaUser.username, password: 'correct-horse-battery' });
r = await viaRecovery.call('POST', '/api/auth/login/mfa', { ticket: r.data.mfa.ticket, recovery: codes[0] });
check('a recovery code completes the login', r.status === 200);
const reuse = new Client();
r = await reuse.call('POST', '/api/auth/login', { identifier: mfaUser.username, password: 'correct-horse-battery' });
r = await reuse.call('POST', '/api/auth/login/mfa', { ticket: r.data.mfa.ticket, recovery: codes[0] });
check('a recovery code works only once', r.status === 401);

// MCP
r = await root.call('POST', '/api/me/tokens', { name: 'smoke' });
const pat = r.data.token;
const mcp = new Client();
mcp.token = pat;
const rpc = (id, method, params) => mcp.call('POST', '/mcp', { jsonrpc: '2.0', id, method, params });
r = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } });
check('MCP initialize', r.data?.result?.serverInfo?.name === 'birb-docs');
r = await rpc(2, 'tools/list');
check('MCP lists tools', r.data?.result?.tools?.length >= 10);
r = await rpc(3, 'tools/call', { name: 'write_item', arguments: { project: project.slug, slug: 'from-mcp', title: 'From MCP', content: '# Hello from MCP\n' } });
check('MCP writes a page', r.data?.result?.isError !== true, JSON.stringify(r.data));
r = await rpc(4, 'tools/call', { name: 'read_item', arguments: { project: project.slug, item: 'from-mcp' } });
check('MCP reads it back', r.data?.result?.content?.[0]?.text?.includes('Hello from MCP'));
const anon = new Client();
r = await anon.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
check('MCP needs a token', r.status === 401);
const cookieOnly = new Client();
cookieOnly.jar = root.jar;
r = await cookieOnly.call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
check('MCP does not accept the session cookie', r.status === 401);
const readerTok = (await reader.c.call('POST', '/api/me/tokens', { name: 'r' })).data.token;
const mcpR = new Client();
mcpR.token = readerTok;
r = await mcpR.call('POST', '/mcp', { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'write_item', arguments: { project: project.slug, slug: 'x', content: 'x' } } });
check('MCP respects roles', r.data?.result?.isError === true);

// Search and cleanup
r = await root.call('GET', '/api/search?q=Hello%20from%20MCP');
check('search finds content', r.data?.some((x) => x.slug === 'from-mcp'));
r = await root.call('DELETE', `/api/projects/${project.slug}`);
check('root deletes the project', r.status === 200);
for (const u of [admin, editor, reader, mfaUser]) await root.call('DELETE', `/api/admin/users/${u.id}`);
await root.call('DELETE', `/api/admin/groups/${groupId}`);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
