import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get, patch, type Me, type Meta, type Project } from './api';

export type ThemePref = 'system' | 'light' | 'dark';

export const applyTheme = (pref: ThemePref, persist = true) => {
  if (persist) localStorage.setItem('bd-theme', pref);
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};

interface Ctx {
  me: Me | null;
  loading: boolean;
  meta: Meta;
  projects: ProjectSummary[];
  refresh: () => Promise<void>;
  refreshMe: () => Promise<void>;
  theme: ThemePref;
  setTheme: (t: ThemePref) => void;
}

export type ProjectSummary = Pick<Project, 'id' | 'slug' | 'name' | 'description' | 'group_id' | 'category_ids' | 'archived' | 'updated_at'> & { shared: number; pages: number; has_logo: number; has_banner: number; repo_url: string };

const empty: Meta = { groups: [], categories: [], templates: [] };
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState<Meta>(empty);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [theme, setThemeState] = useState<ThemePref>((localStorage.getItem('bd-theme') as ThemePref) ?? 'system');

  const refreshMe = useCallback(async () => {
    try {
      setMe(await get<Me>('/me'));
    } catch {
      setMe(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    const [m, p] = await Promise.all([get<Meta>('/meta'), get<ProjectSummary[]>('/projects')]);
    setMeta(m);
    setProjects(p);
  }, []);

  useEffect(() => {
    refreshMe().then(() => setLoading(false));
  }, [refreshMe]);

  useEffect(() => {
    if (me) refresh().catch(() => {});
  }, [me?.user.id, refresh]);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => theme === 'system' && applyTheme('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);

  const setTheme = useCallback((t: ThemePref) => {
    setThemeState(t);
    applyTheme(t);
    if (me) patch('/me', { theme: t }).catch(() => {});
  }, [me]);

  const value = useMemo(() => ({ me, loading, meta, projects, refresh, refreshMe, theme, setTheme }), [me, loading, meta, projects, refresh, refreshMe, theme, setTheme]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
};
