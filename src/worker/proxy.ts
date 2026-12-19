import { Hono } from 'hono';
import { requireAuth } from './session';
import type { AppEnv } from './types';
import { HttpError } from './util';

export const proxy = new Hono<AppEnv>();
proxy.use('*', requireAuth);

const PRIVATE = /^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;
const MAX_BYTES = 1_000_000;

proxy.post('/', async (c) => {
  const b = await c.req.json<{ url: string; method?: string; headers?: Record<string, string>; body?: string }>();
  let url: URL;
  try {
    url = new URL(b.url);
  } catch {
    throw new HttpError(400, 'Invalid URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || PRIVATE.test(url.hostname)) throw new HttpError(400, 'This address is not allowed');
  const method = (b.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new HttpError(400, 'Unsupported method');
  const headers = new Headers();
  for (const [k, v] of Object.entries(b.headers ?? {})) if (!/^(host|cookie|content-length|connection)$/i.test(k)) headers.set(k, String(v).slice(0, 2000));
  const started = Date.now();
  const res = await fetch(url, { method, headers, body: ['GET', 'HEAD'].includes(method) ? undefined : b.body, redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res) throw new HttpError(502, 'The request failed or timed out');
  const buf = await res.arrayBuffer();
  const text = new TextDecoder().decode(buf.slice(0, MAX_BYTES));
  return c.json({
    status: res.status,
    statusText: res.statusText,
    ms: Date.now() - started,
    headers: Object.fromEntries(res.headers),
    body: text,
    truncated: buf.byteLength > MAX_BYTES,
  });
});
