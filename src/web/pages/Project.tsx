import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ago, del, get, patch, post, type Item, type Project } from '../lib/api';
import { useApp } from '../lib/app';
import { Alert, confirmBox, download, Field, Modal, useAsync } from '../components/ui';
import { CodeEditor, type EditorHandle } from '../components/CodeEditor';
import { DocView, type CommentAnchor } from '../components/DocView';
import { CommentsPanel, useComments } from '../components/Comments';
import { HistoryPanel } from '../components/History';
import { ProjectNav, sortItems } from '../components/ProjectNav';
import { renderMarkdown } from '../lib/markdown';
import { hydrateRich } from '../components/Rich';
import { ProjectSettings } from './ProjectSettings';
import { History as HistoryIcon, Pencil, Comment as CommentIcon, Download as DownloadIcon } from '../components/icons';
import { applyTheme, type ThemePref } from '../lib/app';

export const scopedCss = (css?: string) => (css?.trim() ? `.project-theme { ${css.replace(/@import[^;]*;?/gi, '')} }` : '');

const SNIPPETS: [string, string][] = [
  ['Heading', '\n## Heading\n'],
  ['Code', '\n```ts\ncode\n```\n'],
  ['Run JS', '\n```js run\nconsole.log("hello");\n```\n'],
  ['Run Python', '\n```python run\nprint("hello")\n```\n'],
  ['Mermaid', '\n```mermaid\nflowchart LR\n  A[Start] --> B{Decision}\n  B -->|yes| C[Do it]\n  B -->|no| D[Skip]\n```\n'],
  ['Chart', '\n```chart\n{"type":"bar","data":{"labels":["A","B","C"],"datasets":[{"label":"Series","data":[3,5,2]}]}}\n```\n'],
  ['API test', '\n```api\nGET https://api.github.com/zen\n```\n'],
  ['Simulator', '\n```sim\n{"title":"Sine wave","params":{"amp":{"min":1,"max":10,"value":5},"freq":{"min":1,"max":10,"value":2}},"code":"const x=[];const y=[];for(let i=0;i<=200;i++){x.push(i/20);y.push(p.amp*Math.sin(p.freq*i/20));}return {x,series:[{label:\\"y\\",data:y}]}"}\n```\n'],
  ['Demo', '\n```demo\n<button onclick="this.textContent=\'Clicked\'">Click me</button>\n```\n'],
  ['Math', '\n$$\ne^{i\\pi}+1=0\n$$\n'],
  ['Note', '\n> [!NOTE]\n> Text of the note.\n'],
  ['Table', '\n| Column | Column |\n| --- | --- |\n| Cell | Cell |\n'],
];

const NewPage = ({ project, onClose, onDone, kind }: { project: Project; onClose: () => void; onDone: (i: Item) => void; kind: 'page' | 'file' }) => {
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState('');
  const { busy, error, run } = useAsync();
  const submit = (e: React.FormEvent) =>
    run(async () => {
      e.preventDefault();
      const item = await post(`/projects/${project.id}/items`, kind === 'page' ? { kind, title, parent_id: parent || null, content: `# ${title}\n` } : { kind, title: title.split('/').pop(), slug: title, content: '' });
      onDone(item);
    });
  return (
    <Modal title={kind === 'page' ? 'New page' : 'New file'} onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label={kind === 'page' ? 'Title' : 'Path (for example src/index.ts)'}>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {kind === 'page' && (
          <Field label="Parent page">
            <select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">None</option>
              {project.items.filter((i) => i.kind === 'page').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !title.trim()}>Create</button>
        </div>
      </form>
    </Modal>
  );
};

const PageSettings = ({ project, item, onClose, onDone }: { project: Project; item: Item; onClose: () => void; onDone: (deleted?: boolean) => void }) => {
  const [title, setTitle] = useState(item.title);
  const [slug, setSlug] = useState(item.slug);
  const [parent, setParent] = useState(item.parent_id ?? '');
  const [position, setPosition] = useState(item.position);
  const { busy, error, run } = useAsync();
  return (
    <Modal title="Page settings" onClose={onClose}>
      <Alert>{error}</Alert>
      <Field label="Title">
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Address">
        <input value={slug} onChange={(e) => setSlug(e.target.value)} />
      </Field>
      <Field label="Parent page">
        <select value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">None</option>
          {project.items.filter((i) => i.kind === 'page' && i.id !== item.id).map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Order">
        <input type="number" value={position} onChange={(e) => setPosition(Number(e.target.value))} />
      </Field>
      <div className="modal-actions">
        <button
          className="btn btn-danger"
          style={{ marginRight: 'auto' }}
          onClick={() => confirmBox('Delete this page? It can be restored from the project history.') && run(async () => (await del(`/projects/${project.id}/items/${item.id}`), onDone(true)))}
        >
          Delete
        </button>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await patch(`/projects/${project.id}/items/${item.id}`, { title, slug, parent_id: parent || null, position }), onDone()))}>
          Save
        </button>
      </div>
    </Modal>
  );
};

const Preview = ({ content, slug }: { content: string; slug: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(content, `/p/${slug}`), [content, slug]);
  useEffect(() => {
    const el = ref.current!;
    el.innerHTML = html;
    return hydrateRich(el, { canProxy: true });
  }, [html]);
  return <div ref={ref} className="doc" data-readonly="" />;
};

const langOf = (path: string): 'markdown' | 'css' | 'plain' => (/\.md$/i.test(path) ? 'markdown' : /\.css$/i.test(path) ? 'css' : 'plain');

const ItemView = ({ project, item, reloadProject, kind }: { project: Project; item: Item; reloadProject: () => Promise<void>; kind: 'page' | 'file' }) => {
  const [full, setFull] = useState<Item | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [panel, setPanel] = useState<'' | 'comments' | 'history'>('');
  const [draft, setDraft] = useState<CommentAnchor | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const editor = useRef<EditorHandle>(null);
  const { busy, error, setError, run } = useAsync();
  const { rows, reload } = useComments(project.id, item.id);
  const canWrite = project.can.write;

  const load = useCallback(async () => {
    const it = await get<Item>(`/projects/${project.id}/items/${item.id}`);
    setFull(it);
    setTitle(it.title);
    setText(it.content ?? '');
  }, [project.id, item.id]);

  useEffect(() => {
    setEditing(false);
    setPanel('');
    setFull(null);
    load().catch((e) => setError(e.message));
  }, [item.id, load]);

  const dirty = editing && full && (text !== (full.content ?? '') || title !== full.title);
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', on);
    return () => removeEventListener('beforeunload', on);
  }, [dirty]);

  const save = () =>
    run(async () => {
      await patch(`/projects/${project.id}/items/${item.id}`, { title, content: text, message });
      setMessage('');
      await Promise.all([load(), reloadProject()]);
      setEditing(false);
    });

  if (!full) return <div className="main"><Alert>{error}</Alert></div>;

  if (editing)
    return (
      <div className="main" style={{ gridColumn: '2 / -1' }}>
        <div className="main-inner editor-main">
          <div className="doc-head">
            {kind === 'page' ? <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ fontSize: 22, fontWeight: 700 }} aria-label="Title" /> : <h1 style={{ fontFamily: 'var(--mono)', fontSize: 20 }}>{full.slug}</h1>}
            <div className="tools">
              <input placeholder="Describe the change" value={message} onChange={(e) => setMessage(e.target.value)} style={{ width: 220 }} />
              <button className="btn" onClick={() => (dirty && !confirmBox('Discard your changes?') ? null : (setText(full.content ?? ''), setTitle(full.title), setEditing(false)))}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy || !dirty} onClick={save}>
                Save
              </button>
            </div>
          </div>
          <Alert>{error}</Alert>
          {kind === 'page' && (
            <div className="etoolbar">
              {SNIPPETS.map(([name, snip]) => (
                <button key={name} className="btn btn-sm" onClick={() => editor.current?.insert(snip)}>
                  {name}
                </button>
              ))}
              <button className="btn btn-sm" onClick={() => editor.current?.wrap('**', '**')}>Bold</button>
              <button className="btn btn-sm" onClick={() => editor.current?.wrap('`', '`')}>Inline code</button>
              <button className="btn btn-sm" onClick={() => editor.current?.wrap('[', '](https://)')}>Link</button>
            </div>
          )}
          <div className={`editor-wrap${kind === 'file' ? ' single' : ''}`}>
            <CodeEditor ref={editor} value={text} onChange={setText} onSave={save} lang={kind === 'page' ? 'markdown' : langOf(full.slug)} />
            {kind === 'page' && (
              <div className="preview">
                <Preview content={text} slug={project.slug} />
              </div>
            )}
          </div>
        </div>
      </div>
    );

  const head = (
    <div className="doc-head">
      {kind === 'page' ? <h1>{full.title}</h1> : <h1 style={{ fontFamily: 'var(--mono)', fontSize: 22 }}>{full.slug}</h1>}
      <div className="tools">
        <button className="btn btn-sm" onClick={() => setPanel(panel === 'comments' ? '' : 'comments')}>
          <CommentIcon size={14} /> Comments{rows.filter((r) => !r.parent_id && !r.resolved).length ? ` (${rows.filter((r) => !r.parent_id && !r.resolved).length})` : ''}
        </button>
        <button className="btn btn-sm" onClick={() => setPanel(panel === 'history' ? '' : 'history')}>
          <HistoryIcon size={14} /> History
        </button>
        {kind === 'file' && (
          <button className="btn btn-sm" onClick={() => download(full.slug.split('/').pop() || 'file.txt', full.content ?? '')}>
            <DownloadIcon size={14} /> Download
          </button>
        )}
        {canWrite && (
          <button className="btn btn-sm btn-primary" onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {kind === 'page' ? (
        <DocView
          base={`/p/${project.slug}`}
          content={full.content ?? ''}
          canProxy
          comments={rows}
          onAnchor={canWrite ? (a) => (setDraft(a), setPanel('comments')) : undefined}
          onOpenComment={(id) => (setPanel('comments'), setFocus(id))}
          focusComment={focus}
          head={
            <>
              {head}
              <div className="doc-meta">Updated {ago(full.updated_at)}</div>
              <Alert>{error}</Alert>
            </>
          }
        />
      ) : (
        <div className="main" style={{ gridColumn: '2 / -1' }}>
          <div className="main-inner">
            {head}
            <Alert>{error}</Alert>
            <div className="doc">
              <div className="code">
                <pre>
                  <code>{full.content}</code>
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
      {panel === 'comments' && (
        <CommentsPanel
          project={project.id}
          itemId={item.id}
          canManage={project.can.manage}
          canWrite={canWrite}
          draft={draft}
          clearDraft={() => setDraft(null)}
          rows={rows}
          reload={reload}
          onClose={() => setPanel('')}
          onFocus={setFocus}
        />
      )}
      {panel === 'history' && (
        <HistoryPanel
          project={project.id}
          itemId={item.id}
          current={full.content ?? ''}
          canWrite={canWrite}
          onRestored={() => (load(), reloadProject())}
          onClose={() => setPanel('')}
        />
      )}
    </>
  );
};

export const ProjectPage = () => {
  const { project: slug = '', '*': rest = '' } = useParams();
  const nav = useNavigate();
  const { refresh, meta } = useApp();
  const settingsCss = meta.settings?.default_theme_css ?? '';
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<'page' | 'file' | null>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);

  const load = useCallback(async () => {
    try {
      setProject(await get<Project>(`/projects/${slug}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [slug]);
  useEffect(() => {
    setProject(null);
    load();
  }, [load]);

  useEffect(() => {
    const mode = project?.theme_mode;
    if (mode !== 'light' && mode !== 'dark') return undefined;
    applyTheme(mode, false);
    return () => applyTheme((localStorage.getItem('bd-theme') as ThemePref) ?? 'system', false);
  }, [project?.theme_mode]);

  if (error)
    return (
      <div className="page">
        <Alert>{error}</Alert>
        <Link to="/">Back to projects</Link>
      </div>
    );
  if (!project) return null;

  const isFile = rest.startsWith('files/');
  const isSettings = rest === '-/settings';
  const pages = project.items.filter((i) => i.kind === 'page');
  const first = [...pages].filter((p) => !p.parent_id).sort(sortItems)[0] ?? pages[0];
  if (!rest && first) return <Navigate to={`/p/${project.slug}/${first.slug}`} replace />;
  const item = isFile ? project.items.find((i) => i.kind === 'file' && i.slug === rest.slice(6)) : project.items.find((i) => i.kind === 'page' && i.slug === rest);

  return (
    <div className="project-theme">
      <style>{scopedCss(`${settingsCss}\n${project.theme_css}`)}</style>
      {project.has_banner && <div className="hero" style={{ backgroundImage: `url(/api/projects/${project.id}/banner?v=${project.updated_at})` }} />}
    <div className="docs">
      <ProjectNav
        logoUrl={project.has_logo ? `/api/projects/${project.id}/logo?v=${project.updated_at}` : undefined}
        repoUrl={project.repo_url}
        project={project}
        current={rest}
        canWrite={project.can.write}
        canManage={project.can.manage}
        onAddPage={() => setAdding('page')}
        onAddFile={() => setAdding('file')}
        onEdit={setEditingItem}
      />
      {isSettings && project.can.manage ? (
        <ProjectSettings project={project} reload={async () => (await load(), await refresh())} onDeleted={async () => (await refresh(), nav('/'))} />
      ) : item ? (
        <ItemView key={item.id} project={project} item={item} reloadProject={load} kind={item.kind} />
      ) : (
        <div className="main" style={{ gridColumn: '2 / -1' }}>
          <div className="main-inner">{pages.length ? 'This page does not exist.' : 'This project has no pages yet.'}</div>
        </div>
      )}
      {adding && (
        <NewPage
          project={project}
          kind={adding}
          onClose={() => setAdding(null)}
          onDone={async (i) => {
            setAdding(null);
            await load();
            nav(i.kind === 'file' ? `/p/${project.slug}/files/${i.slug}` : `/p/${project.slug}/${i.slug}`);
          }}
        />
      )}
      {editingItem && (
        <PageSettings
          project={project}
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onDone={async (deleted) => {
            const was = editingItem;
            setEditingItem(null);
            await load();
            if (deleted) nav(`/p/${project.slug}`);
            else if (rest === was.slug) nav(`/p/${project.slug}`);
          }}
        />
      )}
    </div>
    </div>
  );
};
