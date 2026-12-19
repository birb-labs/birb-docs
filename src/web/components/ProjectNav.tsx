import { Link } from 'react-router-dom';
import type { Item, Project } from '../lib/api';

export const sortItems = (a: Item, b: Item) => a.position - b.position || a.title.localeCompare(b.title);

export const ProjectNav = ({ project, current, canWrite, canManage, onAddPage, onAddFile, onEdit, prefix = '/p' }: {
  project: { slug: string; name: string; description: string; items: Item[] };
  current: string;
  canWrite: boolean;
  canManage: boolean;
  onAddPage?: () => void;
  onAddFile?: () => void;
  onEdit?: (item: Item) => void;
  prefix?: string;
}) => {
  const base = `${prefix}/${project.slug}`;
  const pages = project.items.filter((i) => i.kind === 'page');
  const files = project.items.filter((i) => i.kind === 'file');
  const tree = (parent: string | null): React.ReactNode =>
    pages
      .filter((p) => p.parent_id === parent)
      .sort(sortItems)
      .map((p) => {
        const kids = pages.some((k) => k.parent_id === p.id);
        return (
          <div key={p.id}>
            <div className="nav-row">
              <Link to={`${base}/${p.slug}`} className={current === p.slug ? 'on' : ''}>
                {p.title}
              </Link>
              {canWrite && onEdit && (
                <button className="gear" title="Page settings" onClick={() => onEdit(p)} aria-label={`Settings for ${p.title}`}>
                  ...
                </button>
              )}
            </div>
            {kids && <div className="kids">{tree(p.id)}</div>}
          </div>
        );
      });
  return (
    <nav className="nav" aria-label="Project navigation">
      <div className="nav-proj">
        <b>{project.name}</b>
        <span className="muted" style={{ fontSize: 12 }}>{project.description}</span>
      </div>
      <h5>Pages</h5>
      {tree(null)}
      {canWrite && onAddPage && (
        <button className="btn btn-sm btn-ghost" onClick={onAddPage} style={{ marginLeft: 4 }}>
          New page
        </button>
      )}
      {(files.length > 0 || canWrite) && <h5>Files</h5>}
      {files.sort(sortItems).map((f) => (
        <div className="nav-row" key={f.id}>
          <Link to={`${base}/files/${f.slug}`} className={current === `files/${f.slug}` ? 'on' : ''} style={{ fontFamily: 'var(--mono)', fontSize: 13 }}>
            {f.slug}
          </Link>
        </div>
      ))}
      {canWrite && onAddFile && (
        <button className="btn btn-sm btn-ghost" onClick={onAddFile} style={{ marginLeft: 4 }}>
          New file
        </button>
      )}
      {canManage && (
        <>
          <h5>Project</h5>
          <Link to={`${base}/-/settings`} className={current === '-/settings' ? 'on' : ''}>
            Settings
          </Link>
        </>
      )}
    </nav>
  );
};

export type { Project };
