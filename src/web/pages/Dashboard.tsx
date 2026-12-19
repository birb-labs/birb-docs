import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ago, post, RANK } from '../lib/api';
import { useApp } from '../lib/app';
import { sectionOf, type Kind } from '../lib/sections';
import { Alert, Field, Modal, useAsync } from '../components/ui';
import { Archive, Book, Folder, FolderTree, Github, Grid, Lock, Plus, Search, Tag, Link as LinkIcon, Settings } from '../components/icons';

const NewProject = ({ onClose, kind }: { onClose: () => void; kind: Kind }) => {
  const { meta, refresh } = useApp();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const templates = meta.templates.filter((t) => (t.kind ?? 'project') === kind);
  const [template, setTemplate] = useState(templates[0]?.id ?? 'tpl-blank');
  const [group, setGroup] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const { busy, error, run } = useAsync();
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const p = await post('/projects', { name, description, template_id: template, kind, group_id: group || null, category_ids: cats });
      await refresh();
      nav(`/p/${p.slug}`);
    });
  };
  return (
    <Modal title="New project" onClose={onClose}>
      <form onSubmit={create}>
        <Alert>{error}</Alert>
        <Field label="Name">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Description">
          <input value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Template">
          <select value={template} onChange={(e) => setTemplate(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="muted" style={{ marginTop: -8, marginBottom: 14, fontSize: 13 }}>{templates.find((t) => t.id === template)?.description}</div>
        <Field label="Group">
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">No group</option>
            {meta.groups.filter((g) => g.kind === kind).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        {meta.categories.some((c) => c.kind === kind) && (
          <div className="chips" style={{ marginBottom: 14 }}>
            {meta.categories.filter((c) => c.kind === kind).map((c) => (
              <button type="button" key={c.id} className={`chip${cats.includes(c.id) ? ' on' : ''}`} onClick={() => setCats(cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id])}>
                <span className="dot" style={{ ['--c' as any]: c.color }} />
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !name.trim()}>Create</button>
        </div>
      </form>
    </Modal>
  );
};

export const Dashboard = ({ kind }: { kind: Kind }) => {
  const sec = sectionOf(kind);
  const { me, meta, projects } = useApp();
  const groups = meta.groups.filter((g) => g.kind === kind);
  const categories = meta.categories.filter((c) => c.kind === kind);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    setGroup(null);
    setCats([]);
  }, [kind]);

  const descendants = useMemo(() => {
    if (!group) return null;
    const ids = new Set([group]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const g of groups) if (g.parent_id && ids.has(g.parent_id) && !ids.has(g.id)) (ids.add(g.id), (grew = true));
    }
    return ids;
  }, [group, groups]);

  const list = projects.filter((p) => {
    if (p.kind !== kind) return false;
    if (!archived && p.archived) return false;
    if (descendants && !(p.group_id && descendants.has(p.group_id))) return false;
    if (cats.length && !cats.every((c) => p.category_ids.includes(c))) return false;
    const t = q.trim().toLowerCase();
    return !t || p.name.toLowerCase().includes(t) || p.description.toLowerCase().includes(t);
  });

  const renderTree = (parent: string | null, depth = 0): React.ReactNode =>
    groups
      .filter((g) => g.parent_id === parent)
      .map((g) => (
        <div key={g.id}>
          <button className={`tree-item${group === g.id ? ' on' : ''}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => setGroup(group === g.id ? null : g.id)}>
            <Folder size={14} /> {g.name}
          </button>
          {renderTree(g.id, depth + 1)}
        </div>
      ));

  return (
    <div className="page">
      <div className="page-head">
        <div className="grow">
          <h1>{sec.label}</h1>
          <div className="muted">{projects.filter((p) => p.kind === kind).length} available to you</div>
        </div>
        {me && RANK[me.user.role] >= RANK.admin && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={14} /> New {sec.single}
          </button>
        )}
      </div>
      <div className="dash">
        <aside className="filters">
          <h4>
            <Search size={13} /> Search
          </h4>
          <input type="search" placeholder="Filter projects" value={q} onChange={(e) => setQ(e.target.value)} />
          {groups.length > 0 && (
            <>
              <h4>
                <FolderTree size={13} /> Groups
              </h4>
              <button className={`tree-item${group === null ? ' on' : ''}`} onClick={() => setGroup(null)}>
                <Grid size={14} /> All projects
              </button>
              {renderTree(null)}
            </>
          )}
          {categories.length > 0 && (
            <>
              <h4>
                <Tag size={13} /> Categories
              </h4>
              <div className="chips">
                {categories.map((c) => (
                  <button key={c.id} className={`chip${cats.includes(c.id) ? ' on' : ''}`} onClick={() => setCats(cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id])}>
                    <span className="dot" style={{ ['--c' as any]: c.color }} />
                    {c.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <h4>
            <Settings size={13} /> Options
          </h4>
          <label className="row">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived
          </label>
        </aside>
        <section>
          {list.length === 0 ? (
            <div className="card muted">{sec.empty}</div>
          ) : (
            <div className="projects">
              {list.map((p) => (
                <Link key={p.id} className="pcard" to={`/p/${p.slug}`}>
                  <div className="pc-body">
                  <div className="pc-title">
                    {p.has_logo ? <img src={`/api/projects/${p.id}/logo?v=${p.updated_at}`} alt="" /> : <span className="logo-fallback">{p.name[0]?.toUpperCase()}</span>}
                    <h3 className="grow">{p.name}</h3>
                    {p.repo_url && (
                      <span title="Linked repository" className="muted">
                        {/github\.com/i.test(p.repo_url) ? <Github size={15} /> : <LinkIcon size={15} />}
                      </span>
                    )}
                  </div>
                  <p>{p.description || 'No description'}</p>
                  <div className="chips">
                    {p.category_ids.map((id) => {
                      const c = meta.categories.find((x) => x.id === id);
                      return c ? (
                        <span key={id} className="chip">
                          <span className="dot" style={{ ['--c' as any]: c.color }} />
                          {c.name}
                        </span>
                      ) : null;
                    })}
                    {p.shared ? <span className="pill accent"><Lock size={11} /> Public link</span> : null}
                    {p.archived ? <span className="pill"><Archive size={11} /> Archived</span> : null}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    <Book size={12} /> {p.pages} pages, updated {ago(p.updated_at)}
                  </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
      {creating && <NewProject kind={kind} onClose={() => setCreating(false)} />}
    </div>
  );
};
