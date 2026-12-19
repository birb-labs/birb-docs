export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const api = async <T = any>(method: string, path: string, body?: unknown): Promise<T> => {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-requested-with': 'birb-docs' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
};

export const get = <T = any>(path: string) => api<T>('GET', path);
export const post = <T = any>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const patch = <T = any>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const put = <T = any>(path: string, body: unknown) => api<T>('PUT', path, body);
export const del = <T = any>(path: string) => api<T>('DELETE', path);

export interface Me {
  user: {
    id: string;
    username: string;
    email: string;
    display_name: string;
    role: 'root' | 'admin' | 'editor' | 'reader';
    must_change_password: number;
    avatar: string | null;
    totp_enabled: number;
    theme: string;
  };
  passkeys: { id: string; name: string; created_at: number; last_used_at: number | null }[];
  recoveryLeft: number;
  google: boolean;
}

export interface Item {
  id: string;
  project_id: string;
  kind: 'page' | 'file';
  parent_id: string | null;
  slug: string;
  title: string;
  position: number;
  content?: string;
  updated_at: number;
  updated_by?: string | null;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  description: string;
  group_id: string | null;
  category_ids: string[];
  theme_css: string;
  theme_mode: string;
  share_token: string | null;
  archived: number;
  repo_url: string;
  has_logo: boolean;
  kind: string;
  updated_at: number;
  items: Item[];
  can: { write: boolean; manage: boolean };
}

export interface Meta {
  groups: { id: string; name: string; parent_id: string | null; position: number; kind: string }[];
  categories: { id: string; name: string; color: string; kind: string }[];
  templates: { id: string; name: string; description: string; builtin: number; kind: string }[];
  settings?: Record<string, string>;
}

export const RANK = { reader: 1, editor: 2, admin: 3, root: 4 } as const;

export const ago = (ts: number) => {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  const units: [number, string][] = [[60, 'minute'], [3600, 'hour'], [86400, 'day'], [2592000, 'month'], [31536000, 'year']];
  let out = 'just now';
  for (const [sec, name] of units) if (s >= sec) out = `${Math.floor(s / sec)} ${name}${Math.floor(s / sec) > 1 ? 's' : ''} ago`;
  return out;
};
