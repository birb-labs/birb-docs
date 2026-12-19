export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SITE_ORIGIN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export type Role = 'root' | 'admin' | 'editor' | 'reader';

export interface User {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: Role;
  must_change_password: number;
  avatar: string | null;
  totp_enabled: number;
  disabled: number;
  theme: string;
  via: 'session' | 'token';
}

export type AppEnv = { Bindings: Env; Variables: { user: User; sessionId?: string } };
