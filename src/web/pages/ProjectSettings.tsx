import { useEffect, useState } from 'react';
import { ago, del, get, patch, post, type Project } from '../lib/api';
import { useApp } from '../lib/app';
import { RANK } from '../lib/api';
import { Alert, confirmBox, Field, useAsync } from '../components/ui';
import { CodeEditor } from '../components/CodeEditor';
import { resizeImage } from '../lib/image';
import { Archive, History as HistoryIcon, Image as ImageIcon, Palette, Settings, Share, Template, Trash } from '../components/icons';
import { useRef } from 'react';

const THEME_SAMPLE = `/* Variables available inside a project: --accent, --accent-soft, --bg, --bg-subtle, --fg, --fg-muted, --border, --code-bg */
--accent: #5b5bd6;
--content-w: 760px;

h1, h2 { letter-spacing: -0.02em; }
`;

type Tab = 'general' | 'theme' | 'sharing' | 'templates' | 'history';

export const ProjectSettings = ({ project, reload, onDeleted }: { project: Project; reload: () => Promise<void>; onDeleted: () => void }) => {
  const { me, meta } = useApp();
  const [tab, setTab] = useState<Tab>('general');
  const isAdmin = !!me && RANK[me.user.role] >= RANK.admin;
  return (
    <div className="main" style={{ gridColumn: '2 / -1' }}>
      <div className="main-inner" style={{ maxWidth: 820 }}>
        <h1 style={{ marginTop: 0 }}>Project settings</h1>
        <div className="tabs">
          {([['general', Settings], ['theme', Palette], ['sharing', Share], ['templates', Template], ['history', HistoryIcon]] as [Tab, typeof Settings][]).map(([t, Icon]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              <Icon size={15} /> {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
        {tab === 'general' && <General project={project} reload={reload} onDeleted={onDeleted} meta={meta} />}
        {tab === 'theme' && (isAdmin ? <Theme project={project} reload={reload} /> : <Alert kind="warn">Only administrators can edit the theme.</Alert>)}
        {tab === 'sharing' && <Sharing project={project} reload={reload} />}
        {tab === 'templates' && <Templates project={project} reload={reload} meta={meta} />}
        {tab === 'history' && <Timeline project={project} reload={reload} />}
      </div>
    </div>
  );
};

const General = ({ project, reload, onDeleted, meta }: { project: Project; reload: () => Promise<void>; onDeleted: () => void; meta: ReturnType<typeof useApp>['meta'] }) => {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [slug, setSlug] = useState(project.slug);
  const [group, setGroup] = useState(project.group_id ?? '');
  const [cats, setCats] = useState(project.category_ids);
  const [archived, setArchived] = useState(!!project.archived);
  const [repo, setRepo] = useState(project.repo_url ?? '');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsync();
  return (
    <>
      <Alert>{error}</Alert>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description">
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Address">
        <input value={slug} onChange={(e) => setSlug(e.target.value)} />
      </Field>
      <Field label="Repository link (https://)">
        <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="https://github.com/birb-labs/project" />
      </Field>
      <Media project={project} reload={reload} />
      <Field label="Group">
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">No group</option>
          {meta.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="chips" style={{ marginBottom: 14 }}>
        {meta.categories.map((c) => (
          <button key={c.id} className={`chip${cats.includes(c.id) ? ' on' : ''}`} onClick={() => setCats(cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id])}>
            <span className="dot" style={{ ['--c' as any]: c.color }} />
            {c.name}
          </button>
        ))}
      </div>
      <label className="row" style={{ marginBottom: 16 }}>
        <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> <Archive size={14} /> Archived
      </label>
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await patch(`/projects/${project.id}`, { name, description, slug, repo_url: repo, group_id: group || null, category_ids: cats, archived: archived ? 1 : 0 });
              setSaved(true);
              await reload();
              if (slug !== project.slug) location.replace(`/p/${slug}/-/settings`);
            })
          }
        >
          Save
        </button>
        {saved && <span className="muted">Saved</span>}
        <span className="grow" />
        <button
          className="btn btn-danger"
          onClick={() => confirmBox(`Delete the project "${project.name}" with all pages and history? This cannot be undone.`) && run(async () => (await del(`/projects/${project.id}`), onDeleted()))}
        >
          <Trash size={14} /> Delete project
        </button>
      </div>
    </>
  );
};

const Theme = ({ project, reload }: { project: Project; reload: () => Promise<void> }) => {
  const [css, setCss] = useState(project.theme_css);
  const [mode, setMode] = useState(project.theme_mode);
  const { busy, error, run } = useAsync();
  return (
    <>
      <p className="muted">
        CSS is applied only inside this project. Declarations at the top level apply to the project container, so you can set variables such as <code>--accent</code> directly.
      </p>
      <Alert>{error}</Alert>
      <Field label="Color mode">
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="auto">Follow the system</option>
          <option value="light">Always light</option>
          <option value="dark">Always dark</option>
        </select>
      </Field>
      <div className="editor-wrap single" style={{ height: 380, marginBottom: 12 }}>
        <CodeEditor value={css} onChange={setCss} lang="css" />
      </div>
      <div className="row">
        <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await patch(`/projects/${project.id}`, { theme_css: css, theme_mode: mode }), await reload()))}>
          Save theme
        </button>
        <button className="btn" onClick={() => setCss(THEME_SAMPLE)}>
          Insert starter
        </button>
        <button className="btn" onClick={() => setCss('')}>
          Clear
        </button>
      </div>
    </>
  );
};

const Sharing = ({ project, reload }: { project: Project; reload: () => Promise<void> }) => {
  const { busy, error, run } = useAsync();
  const url = project.share_token ? `${location.origin}/share/${project.share_token}` : '';
  return (
    <>
      <p className="muted">Anyone with the link can read this project without signing in. Comments and history stay private.</p>
      <Alert>{error}</Alert>
      {url ? (
        <>
          <Field label="Public link">
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </Field>
          <div className="row">
            <button className="btn" onClick={() => navigator.clipboard.writeText(url)}>Copy link</button>
            <button className="btn" disabled={busy} onClick={() => confirmBox('The old link will stop working. Continue?') && run(async () => (await post(`/projects/${project.id}/share`, { enabled: true, rotate: true }), await reload()))}>
              Generate a new link
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => (await post(`/projects/${project.id}/share`, { enabled: false }), await reload()))}>
              Stop sharing
            </button>
          </div>
        </>
      ) : (
        <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await post(`/projects/${project.id}/share`, { enabled: true }), await reload()))}>
          Create public link
        </button>
      )}
    </>
  );
};

const Templates = ({ project, reload, meta }: { project: Project; reload: () => Promise<void>; meta: ReturnType<typeof useApp>['meta'] }) => {
  const { refresh } = useApp();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState('');
  const [apply, setApply] = useState(meta.templates[0]?.id ?? '');
  const { busy, error, run } = useAsync();
  const [msg, setMsg] = useState('');
  return (
    <>
      <Alert>{error}</Alert>
      {msg && <Alert kind="info">{msg}</Alert>}
      <h3>Save this project as a template</h3>
      <Field label="Template name">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description">
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await post('/templates', { project: project.id, name, description }), await refresh(), setMsg('Template saved')))}>
        Save template
      </button>
      <h3 style={{ marginTop: 32 }}>Add template content to this project</h3>
      <p className="muted">Pages and files from the template are added next to the existing ones. Same-named items are replaced and the previous text stays in the history.</p>
      <div className="row">
        <select value={apply} onChange={(e) => setApply(e.target.value)} style={{ width: 'auto', minWidth: 240 }}>
          {meta.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="btn" disabled={busy || !apply} onClick={() => confirmBox('Apply this template?') && run(async () => (await post(`/projects/${project.id}/apply-template`, { template_id: apply }), await reload(), setMsg('Template applied')))}>
          Apply
        </button>
      </div>
    </>
  );
};

const Timeline = ({ project, reload }: { project: Project; reload: () => Promise<void> }) => {
  const [rows, setRows] = useState<any[]>([]);
  const { busy, error, run } = useAsync();
  const [msg, setMsg] = useState('');
  const load = () => get(`/projects/${project.id}/history`).then(setRows).catch(() => {});
  useEffect(() => {
    load();
  }, [project.id, project.updated_at]);
  return (
    <>
      <p className="muted">Every save is kept. Restoring a point brings every page and file back to how it was then, and is itself recorded in the history.</p>
      <Alert>{error}</Alert>
      {msg && <Alert kind="info">{msg}</Alert>}
      <table className="grid">
        <thead>
          <tr>
            <th>When</th>
            <th>Item</th>
            <th>Author</th>
            <th>Change</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td title={new Date(r.created_at).toLocaleString()}>{ago(r.created_at)}</td>
              <td>{r.title}</td>
              <td>{r.author ?? ''}</td>
              <td>{r.deleted ? 'Deleted' : r.message}</td>
              <td>
                <button
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() =>
                    confirmBox(`Restore the whole project to ${new Date(r.created_at).toLocaleString()}?`) &&
                    run(async () => {
                      const res = await post(`/projects/${project.id}/restore`, { timestamp: r.created_at });
                      setMsg(`${res.changed} items restored`);
                      await reload();
                      load();
                    })
                  }
                >
                  Restore project to here
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

const Media = ({ project, reload }: { project: Project; reload: () => Promise<void> }) => {
  const logo = useRef<HTMLInputElement>(null);
  const banner = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAsync();
  const v = project.updated_at;
  const pick = (key: 'logo' | 'banner', w: number, h: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) run(async () => (await patch(`/projects/${project.id}`, { [key]: await resizeImage(f, w, h) }), await reload()));
  };
  return (
    <div style={{ marginBottom: 16 }}>
      <Alert>{error}</Alert>
      <div className="media-row">
        {project.has_logo ? <img className="thumb" src={`/api/projects/${project.id}/logo?v=${v}`} alt="" /> : <span className="thumb logo-fallback" style={{ width: 72, height: 72, fontSize: 28 }}>{project.name[0]?.toUpperCase()}</span>}
        <div>
          <b>Logo</b>
          <div className="row" style={{ marginTop: 6 }}>
            <input ref={logo} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={pick('logo', 192, 192)} />
            <button className="btn btn-sm" disabled={busy} onClick={() => logo.current?.click()}>
              <ImageIcon size={14} /> Choose image
            </button>
            {project.has_logo && (
              <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run(async () => (await patch(`/projects/${project.id}`, { logo: null }), await reload()))}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="media-row">
        {project.has_banner ? <img className="thumb wide" src={`/api/projects/${project.id}/banner?v=${v}`} alt="" /> : <span className="thumb wide" />}
        <div>
          <b>Banner</b>
          <div className="muted" style={{ fontSize: 12 }}>Shown on the project card and above the documentation.</div>
          <div className="row" style={{ marginTop: 6 }}>
            <input ref={banner} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick('banner', 1200, 600)} />
            <button className="btn btn-sm" disabled={busy} onClick={() => banner.current?.click()}>
              <ImageIcon size={14} /> Choose image
            </button>
            {project.has_banner && (
              <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run(async () => (await patch(`/projects/${project.id}`, { banner: null }), await reload()))}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
