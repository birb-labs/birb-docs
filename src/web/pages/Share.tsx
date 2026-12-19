import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get } from '../lib/api';
import { applyTheme, type ThemePref } from '../lib/app';
import { DocView } from '../components/DocView';
import { ProjectNav, sortItems } from '../components/ProjectNav';
import { Logo, ThemeSwitch } from '../components/Shell';
import { scopedCss } from './Project';

export const Share = () => {
  const { token, '*': rest = '' } = useParams();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [pref, setPref] = useState<ThemePref>((localStorage.getItem('bd-theme') as ThemePref) ?? 'system');

  useEffect(() => {
    get(`/public/${token}`).then(setData).catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    if (data?.project.theme_mode === 'light' || data?.project.theme_mode === 'dark') applyTheme(data.project.theme_mode, false);
  }, [data]);

  const items = data?.items ?? [];
  const page = useMemo(() => {
    const pages = items.filter((i: any) => i.kind === 'page');
    return pages.find((p: any) => p.slug === rest) ?? [...pages].filter((p: any) => !p.parent_id).sort(sortItems)[0] ?? pages[0];
  }, [items, rest]);

  if (error)
    return (
      <div className="auth">
        <div className="card auth-card">
          <h1>Not available</h1>
          <p className="muted">{error}</p>
        </div>
      </div>
    );
  if (!data) return null;
  const nav = { slug: token!, name: data.project.name, description: data.project.description, items: items.map((i: any) => ({ ...i, project_id: '' })) };
  return (
    <>
      <header className="topbar">
        <span className="brand">
          <Logo /> {data.project.name}
        </span>
        <div className="grow" />
        <ThemeSwitch value={pref} onChange={(t) => (setPref(t), applyTheme(t))} />
        <Link className="btn btn-sm" to="/login">
          Sign in
        </Link>
      </header>
      <div className="project-theme">
        <style>{scopedCss(data.project.theme_css)}</style>
        {data.project.has_banner && <div className="hero" style={{ backgroundImage: `url(/api/public/${token}/banner)` }} />}
      <div className="docs">
        <ProjectNav project={nav} current={page?.slug ?? ''} canWrite={false} canManage={false} prefix="/share" logoUrl={data.project.has_logo ? `/api/public/${token}/logo` : undefined} repoUrl={data.project.repo_url} />
        {page ? <DocView key={page.id} base={`/share/${token}`} content={page.content ?? ''} canProxy={false} /> : <div className="main">This project has no pages yet.</div>}
      </div>
      </div>
    </>
  );
};
