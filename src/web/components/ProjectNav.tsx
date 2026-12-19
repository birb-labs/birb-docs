import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Item } from '../lib/api';
import { Chevron, FileIcon, FileText, Folder, FolderOpen, Github, Link as LinkIcon, Plus, Settings, Layers, FolderTree, Book } from './icons';

export const sortItems = (a: Item, b: Item) => a.position - b.position || a.title.localeCompare(b.title);

const KEY = 'bd-nav-open';
const loadOpen = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};

interface FileNode {
  name: string;
  path: string;
  file?: Item;
  children: Map<string, FileNode>;
}

const buildFiles = (files: Item[]) => {
  const root: FileNode = { name: '', path: '', children: new Map() };
  for (const f of files) {
    let cur = root;
    const parts = f.slug.split('/');
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (!cur.children.has(part)) cur.children.set(part, { name: part, path, children: new Map() });
      cur = cur.children.get(part)!;
      if (i === parts.length - 1) cur.file = f;
    });
  }
  return root;
};

export const ProjectNav = ({ project, current, canWrite, canManage, onAddPage, onAddFile, onEdit, prefix = '/p', logoUrl, repoUrl }: {
  project: { slug: string; name: string; description: string; items: Item[] };
  current: string;
  canWrite: boolean;
  canManage: boolean;
  onAddPage?: () => void;
  onAddFile?: () => void;
  onEdit?: (item: Item) => void;
  prefix?: string;
  logoUrl?: string;
  repoUrl?: string;
}) => {
  const base = `${prefix}/${project.slug}`;
  const pages = project.items.filter((i) => i.kind === 'page');
  const files = project.items.filter((i) => i.kind === 'file');
  const [open, setOpen] = useState(loadOpen);
  const flip = (key: string, value: boolean) =>
    setOpen((o) => {
      const next = { ...o, [key]: value };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });

  const ancestors = (id: string | null): string[] => {
    const out: string[] = [];
    for (let p = pages.find((x) => x.id === id); p; p = pages.find((x) => x.id === p!.parent_id)) out.push(`${project.slug}:p:${p.id}`);
    return out;
  };
  const currentPage = pages.find((p) => p.slug === current);
  useEffect(() => {
    const keys: string[] = [];
    if (currentPage) keys.push(...ancestors(currentPage.parent_id));
    if (current.startsWith('files/')) {
      const parts = current.slice(6).split('/');
      for (let i = 1; i < parts.length; i++) keys.push(`${project.slug}:f:${parts.slice(0, i).join('/')}`);
    }
    if (keys.length) setOpen((o) => (keys.every((k) => o[k]) ? o : { ...o, ...Object.fromEntries(keys.map((k) => [k, true])) }));
  }, [current, project.slug, project.items.length]);

  const isOpen = (key: string) => !!open[key];

  const tree = (parent: string | null, depth: number): React.ReactNode =>
    pages
      .filter((p) => p.parent_id === parent)
      .sort(sortItems)
      .map((p) => {
        const hasKids = pages.some((k) => k.parent_id === p.id);
        const key = `${project.slug}:p:${p.id}`;
        const topic = depth === 0 && hasKids;
        return (
          <div key={p.id}>
            <div className={`nt-row${topic ? ' topic' : ''}`}>
              <button className={`twist${isOpen(key) ? ' open' : ''}${hasKids ? '' : ' empty'}`} onClick={() => flip(key, !isOpen(key))} aria-label={isOpen(key) ? 'Collapse' : 'Expand'} tabIndex={hasKids ? 0 : -1}>
                <Chevron size={13} />
              </button>
              <Link to={`${base}/${p.slug}`} className={current === p.slug ? 'on' : ''}>
                {hasKids ? <Layers size={14} /> : <FileText size={14} />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title}</span>
              </Link>
              {canWrite && onEdit && (
                <button className="gear" title="Page settings" onClick={() => onEdit(p)} aria-label={`Settings for ${p.title}`}>
                  <Settings size={13} />
                </button>
              )}
            </div>
            {hasKids && isOpen(key) && <div className="nt-kids">{tree(p.id, depth + 1)}</div>}
          </div>
        );
      });

  const fileTree = (node: FileNode): React.ReactNode =>
    [...node.children.values()]
      .sort((a, b) => Number(!!a.file && a.children.size === 0) - Number(!!b.file && b.children.size === 0) || a.name.localeCompare(b.name))
      .map((n) => {
        const key = `${project.slug}:f:${n.path}`;
        if (n.file && n.children.size === 0)
          return (
            <div className="nt-row" key={n.path}>
              <span className="twist empty" />
              <Link to={`${base}/files/${n.file.slug}`} className={`nt-file${current === `files/${n.file.slug}` ? ' on' : ''}`}>
                <FileIcon name={n.name} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.name}</span>
              </Link>
            </div>
          );
        return (
          <div key={n.path}>
            <div className="nt-row">
              <button className={`twist${isOpen(key) ? ' open' : ''}`} onClick={() => flip(key, !isOpen(key))} aria-label={isOpen(key) ? 'Collapse' : 'Expand'}>
                <Chevron size={13} />
              </button>
              <button className="label nt-file" onClick={() => flip(key, !isOpen(key))}>
                {isOpen(key) ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span>{n.name}</span>
              </button>
            </div>
            {isOpen(key) && <div className="nt-kids">{fileTree(n)}</div>}
          </div>
        );
      });

  const allPageKeys = pages.filter((p) => pages.some((k) => k.parent_id === p.id)).map((p) => `${project.slug}:p:${p.id}`);
  return (
    <nav className="nav" aria-label="Project navigation">
      <div className="nav-head">
        {logoUrl ? <img src={logoUrl} alt="" /> : <span className="logo-fallback">{project.name[0]?.toUpperCase()}</span>}
        <div style={{ minWidth: 0 }}>
          <b>{project.name}</b>
          {repoUrl && (
            <a className="repo-link" href={repoUrl} target="_blank" rel="noopener noreferrer">
              {/github\.com/i.test(repoUrl) ? <Github size={12} /> : <LinkIcon size={12} />} Repository
            </a>
          )}
        </div>
      </div>
      {project.description && <div className="muted" style={{ fontSize: 12, padding: '0 8px 6px' }}>{project.description}</div>}
      <h5>
        <Book size={13} /> Pages
        {allPageKeys.length > 0 && (
          <button className="gear" style={{ marginLeft: 'auto', opacity: 1, fontSize: 11 }} onClick={() => setOpen((o) => { const all = allPageKeys.every((k) => o[k]); const next = { ...o, ...Object.fromEntries(allPageKeys.map((k) => [k, !all])) }; localStorage.setItem(KEY, JSON.stringify(next)); return next; })}>
            Toggle all
          </button>
        )}
      </h5>
      {tree(null, 0)}
      {canWrite && onAddPage && (
        <button className="btn btn-sm btn-ghost" onClick={onAddPage} style={{ marginLeft: 4 }}>
          <Plus size={13} /> New page
        </button>
      )}
      {(files.length > 0 || canWrite) && (
        <h5>
          <FolderTree size={13} /> Files
        </h5>
      )}
      {fileTree(buildFiles(files))}
      {canWrite && onAddFile && (
        <button className="btn btn-sm btn-ghost" onClick={onAddFile} style={{ marginLeft: 4 }}>
          <Plus size={13} /> New file
        </button>
      )}
      {canManage && (
        <>
          <h5>
            <Settings size={13} /> Project
          </h5>
          <div className="nt-row">
            <span className="twist empty" />
            <Link to={`${base}/-/settings`} className={current === '-/settings' ? 'on' : ''}>
              <Settings size={14} /> Settings
            </Link>
          </div>
        </>
      )}
    </nav>
  );
};
