import { Hono } from 'hono';
import { admin } from './admin';
import { api, publicApi } from './api';
import { authMe, authPublic } from './auth';
import { mcp } from './mcp';
import { proxy } from './proxy';
import { ensureSeed } from './seed';
import type { AppEnv } from './types';
import { HttpError } from './util';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  await ensureSeed(c.env);
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
  c.header('X-Frame-Options', 'DENY');
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});

app.get('/healthz', (c) => c.json({ ok: true }));
app.route('/api/auth', authPublic);
app.route('/api/me', authMe);
app.route('/api/public', publicApi);
app.route('/api/admin', admin);
app.route('/api/proxy', proxy);
app.route('/api', api);
app.route('/mcp', mcp);

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: 'Internal error' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

export default app;
