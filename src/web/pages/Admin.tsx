import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ago, del, get, patch, post, put, RANK } from '../lib/api';
import { useApp } from '../lib/app';
import { Alert, Avatar, confirmBox, Field, Modal, useAsync } from '../components/ui';
import { SECTIONS, type Kind } from '../lib/sections';
import { CodeEditor } from '../components/CodeEditor';
import { FolderTree, Settings, Tag, Template, Users as UsersIcon, User as UserIcon, Folder, Plus } from '../components/icons';

const Tabs = () => {
  const loc = useLocation();
  const items: [string, string, typeof Settings][] = [
    ['/admin', 'Users', UserIcon],
    ['/admin/groups', 'User groups', UsersIcon],
    ['/admin/organization', 'Project groups and categories', FolderTree],
    ['/admin/templates', 'Templates', Template],
    ['/admin/settings', 'Site settings', Settings],
  ];
  return (
    <div className="tabs">
      {items.map(([to, label, Icon]) => (
        <Link key={to} to={to} className={loc.pathname === to ? 'on' : ''}>
          <Icon size={15} /> {label}
        </Link>
      ))}
    </div>
  );
};

export const Admin = () => {
  const { me } = useApp();
  if (!me || RANK[me.user.role] < RANK.admin) return <Navigate to="/" replace />;
  return (
    <div className="page">
      <div className="page-head">
        <div className="grow">
          <h1>Administration</h1>
        </div>
      </div>
      <Tabs />
      <Routes>
        <Route index element={<Users />} />
        <Route path="groups" element={<Groups />} />
        <Route path="organization" element={<Organization />} />
        <Route path="templates" element={<TemplatesAdmin />} />
        <Route path="settings" element={<SiteSettings />} />
      </Routes>
    </div>
  );
};

const GrantEditor = ({ subjectType, subjectId, grants, onChange }: { subjectType: 'user' | 'group'; subjectId: string; grants: { id: string; target_type: string; target_id: string }[]; onChange: () => void }) => {
  const { meta, projects } = useApp();
  const [type, setType] = useState('project');
  const [target, setTarget] = useState('');
  const { busy, error, run } = useAsync();
  const name = (g: { target_type: string; target_id: string }) =>
    g.target_type === 'all'
      ? 'Every project'
      : g.target_type === 'project'
        ? `Project: ${projects.find((p) => p.id === g.target_id)?.name ?? g.target_id}`
        : g.target_type === 'pgroup'
          ? `Group: ${meta.groups.find((x) => x.id === g.target_id)?.name ?? g.target_id}`
          : `Category: ${meta.categories.find((x) => x.id === g.target_id)?.name ?? g.target_id}`;
  const options = type === 'project' ? projects.map((p) => [p.id, p.name]) : type === 'pgroup' ? meta.groups.map((g) => [g.id, g.name]) : type === 'category' ? meta.categories.map((c) => [c.id, c.name]) : [];
  return (
    <div>
      <Alert>{error}</Alert>
      <div className="chips" style={{ marginBottom: 10 }}>
        {grants.length === 0 && <span className="muted">No access granted</span>}
        {grants.map((g) => (
          <span key={g.id} className="chip">
            {name(g)}
            <button className="btn btn-sm btn-ghost btn-danger" style={{ height: 20, padding: '0 4px' }} onClick={() => run(async () => (await del(`/admin/grants/${g.id}`), onChange()))} aria-label="Remove access">
              x
            </button>
          </span>
        ))}
      </div>
      <div className="row">
        <select value={type} onChange={(e) => (setType(e.target.value), setTarget(''))} style={{ width: 'auto' }}>
          <option value="project">A project</option>
          <option value="pgroup">A project group</option>
          <option value="category">A category</option>
          <option value="all">Everything</option>
        </select>
        {type !== 'all' && (
          <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 'auto', minWidth: 180 }}>
            <option value="">Choose</option>
            {options.map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        )}
        <button
          className="btn btn-sm"
          disabled={busy || (type !== 'all' && !target)}
          onClick={() => run(async () => (await post('/admin/grants', { subject_type: subjectType, subject_id: subjectId, target_type: type, target_id: target }), onChange()))}
        >
          Grant access
        </button>
      </div>
    </div>
  );
};

const Users = () => {
  const { me } = useApp();
  const [users, setUsers] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { error, run } = useAsync();
  const load = useCallback(() => {
    get('/admin/users').then(setUsers);
    get('/admin/groups').then(setGroups);
  }, []);
  useEffect(load, [load]);
  const isRoot = me?.user.role === 'root';
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <span className="grow muted">{users.length} users</span>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={14} /> Add user
        </button>
      </div>
      <Alert>{error}</Alert>
      <table className="grid">
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Sign-in</th>
            <th>Last seen</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => {
            const protectedUser = u.role === 'root' || (!isRoot && RANK[u.role as keyof typeof RANK] >= RANK.admin);
            return (
              <>
                <tr key={u.id}>
                  <td>
                    <div className="row">
                      <Avatar user={u} />
                      <div>
                        <b>{u.display_name || u.username}</b> {u.disabled ? <span className="pill bad">Disabled</span> : null}
                        <div className="muted" style={{ fontSize: 12 }}>
                          {u.username}, {u.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="pill">{u.role}</span>
                  </td>
                  <td className="muted">
                    {[u.totp_enabled ? 'TOTP' : '', u.google ? 'Google' : ''].filter(Boolean).join(', ') || 'Password'}
                  </td>
                  <td className="muted">{u.last_login_at ? ago(u.last_login_at) : 'Never'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn btn-sm" onClick={() => setOpen(open === u.id ? null : u.id)}>
                      {open === u.id ? 'Close' : 'Manage'}
                    </button>
                  </td>
                </tr>
                {open === u.id && (
                  <tr key={`${u.id}-d`}>
                    <td colSpan={5}>
                      <UserDetail user={u} groups={groups} protectedUser={protectedUser} isRoot={isRoot} reload={load} />
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
      {creating && <CreateUser isRoot={isRoot} onClose={() => setCreating(false)} onDone={() => (setCreating(false), load())} />}
      {void run}
    </>
  );
};

const UserDetail = ({ user, groups, protectedUser, isRoot, reload }: { user: any; groups: any[]; protectedUser: boolean; isRoot: boolean; reload: () => void }) => {
  const { me } = useApp();
  const [role, setRole] = useState(user.role);
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAsync();
  const roles = isRoot ? ['admin', 'editor', 'reader'] : ['editor', 'reader'];
  return (
    <div className="card" style={{ margin: '8px 0 16px' }}>
      <Alert>{error}</Alert>
      {protectedUser ? (
        <p className="muted">{user.role === 'root' ? 'The root user cannot be changed or deleted from here.' : 'Only root can manage administrators.'}</p>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            <select value={role} onChange={(e) => setRole(e.target.value)} style={{ width: 'auto' }}>
              {roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button className="btn btn-sm" disabled={busy || role === user.role} onClick={() => run(async () => (await patch(`/admin/users/${user.id}`, { role }), reload()))}>
              Change role
            </button>
            <input type="password" placeholder="New password (10+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} style={{ width: 240 }} />
            <button className="btn btn-sm" disabled={busy || password.length < 10} onClick={() => run(async () => (await patch(`/admin/users/${user.id}`, { password }), setPassword(''), reload()))}>
              Reset password
            </button>
          </div>
          <div className="row" style={{ marginBottom: 14 }}>
            <button className="btn btn-sm" onClick={() => run(async () => (await patch(`/admin/users/${user.id}`, { disabled: !user.disabled }), reload()))}>
              {user.disabled ? 'Enable account' : 'Disable account'}
            </button>
            <button className="btn btn-sm" onClick={() => confirmBox('Remove two-step verification and passkeys for this user?') && run(async () => (await post(`/admin/users/${user.id}/reset-mfa`), reload()))}>
              Reset two-step verification
            </button>
            {user.id !== me?.user.id && (
              <button className="btn btn-sm btn-danger" onClick={() => confirmBox(`Delete ${user.username}?`) && run(async () => (await del(`/admin/users/${user.id}`), reload()))}>
                Delete user
              </button>
            )}
          </div>
        </>
      )}
      <h4>Groups</h4>
      <div className="chips" style={{ marginBottom: 14 }}>
        {groups.map((g) => {
          const on = user.group_ids.includes(g.id);
          return (
            <button
              key={g.id}
              className={`chip${on ? ' on' : ''}`}
              disabled={protectedUser && user.role === 'root'}
              onClick={() => run(async () => (await put(`/admin/groups/${g.id}/members`, { user_ids: on ? g.user_ids.filter((x: string) => x !== user.id) : [...g.user_ids, user.id] }), reload()))}
            >
              {g.name}
            </button>
          );
        })}
        {groups.length === 0 && <span className="muted">No user groups yet</span>}
      </div>
      {user.role !== 'root' && (
        <>
          <h4>Direct access</h4>
          <GrantEditor subjectType="user" subjectId={user.id} grants={user.grants} onChange={reload} />
        </>
      )}
    </div>
  );
};

const CreateUser = ({ isRoot, onClose, onDone }: { isRoot: boolean; onClose: () => void; onDone: () => void }) => {
  const [f, setF] = useState({ username: '', email: '', display_name: '', role: 'reader', password: '' });
  const { busy, error, run } = useAsync();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), run(async () => (await post('/admin/users', f), onDone())))}>
        <Alert>{error}</Alert>
        <Field label="Username">
          <input autoFocus value={f.username} onChange={set('username')} />
        </Field>
        <Field label="Email">
          <input type="email" value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Display name">
          <input value={f.display_name} onChange={set('display_name')} />
        </Field>
        <Field label="Role">
          <select value={f.role} onChange={set('role')}>
            {isRoot && <option value="admin">admin</option>}
            <option value="editor">editor</option>
            <option value="reader">reader</option>
          </select>
        </Field>
        <Field label="Initial password (10+ characters, the user must change it)">
          <input type="password" value={f.password} onChange={set('password')} />
        </Field>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Create</button>
        </div>
      </form>
    </Modal>
  );
};

const Groups = () => {
  const { me } = useApp();
  const [groups, setGroups] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { error, run } = useAsync();
  const load = useCallback(() => {
    get('/admin/groups').then(setGroups);
    get('/admin/users').then(setUsers);
  }, []);
  useEffect(load, [load]);
  void me;
  return (
    <>
      <Alert>{error}</Alert>
      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder="New group name" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 280 }} />
        <button className="btn btn-primary" disabled={!name.trim()} onClick={() => run(async () => (await post('/admin/groups', { name }), setName(''), load()))}>
          Create group
        </button>
      </div>
      {groups.map((g) => (
        <div className="card" key={g.id} style={{ marginBottom: 12 }}>
          <div className="row">
            <b className="grow">{g.name}</b>
            <span className="muted">{g.user_ids.length} members</span>
            <button className="btn btn-sm" onClick={() => setOpen(open === g.id ? null : g.id)}>
              {open === g.id ? 'Close' : 'Manage'}
            </button>
          </div>
          {open === g.id && (
            <div style={{ marginTop: 14 }}>
              <h4>Members</h4>
              <div className="chips" style={{ marginBottom: 14 }}>
                {users.filter((u) => u.role !== 'root').map((u) => {
                  const on = g.user_ids.includes(u.id);
                  return (
                    <button key={u.id} className={`chip${on ? ' on' : ''}`} onClick={() => run(async () => (await put(`/admin/groups/${g.id}/members`, { user_ids: on ? g.user_ids.filter((x: string) => x !== u.id) : [...g.user_ids, u.id] }), load()))}>
                      {u.username}
                    </button>
                  );
                })}
              </div>
              <h4>Access</h4>
              <GrantEditor subjectType="group" subjectId={g.id} grants={g.grants} onChange={load} />
              <div className="modal-actions">
                <button className="btn btn-danger" onClick={() => confirmBox(`Delete the group ${g.name}?`) && run(async () => (await del(`/admin/groups/${g.id}`), load()))}>
                  Delete group
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </>
  );
};

const Organization = () => {
  const { meta, refresh } = useApp();
  const [kind, setKind] = useState<Kind>('project');
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [cat, setCat] = useState('');
  const [color, setColor] = useState('#5b5bd6');
  const { error, run } = useAsync();
  const tree = (p: string | null, depth = 0): React.ReactNode =>
    meta.groups
      .filter((g) => g.kind === kind && g.parent_id === p)
      .map((g) => (
        <div key={g.id}>
          <div className="row" style={{ paddingLeft: depth * 20, marginBottom: 6 }}>
            <Folder size={15} />
            <span className="grow">{g.name}</span>
            <button
              className="btn btn-sm"
              onClick={() => {
                const n = window.prompt('New name', g.name);
                if (n?.trim()) run(async () => (await patch(`/admin/project-groups/${g.id}`, { name: n }), await refresh()));
              }}
            >
              Rename
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => confirmBox(`Delete the group ${g.name}? Its projects become ungrouped.`) && run(async () => (await del(`/admin/project-groups/${g.id}`), await refresh()))}>
              Delete
            </button>
          </div>
          {tree(g.id, depth + 1)}
        </div>
      ));
  return (
    <>
      <Alert>{error}</Alert>
      <div className="seg" style={{ marginBottom: 16 }}>
        {SECTIONS.map((x) => (
          <button key={x.kind} className={kind === x.kind ? 'on' : ''} onClick={() => (setKind(x.kind), setParent(''))} style={{ width: 'auto', padding: '0 14px' }}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="dash" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <section>
          <h3 className="row"><FolderTree size={17} /> Project groups</h3>
          {tree(null)}
          <div className="row" style={{ marginTop: 14 }}>
            <input placeholder="Group name" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 200 }} />
            <select value={parent} onChange={(e) => setParent(e.target.value)} style={{ width: 'auto' }}>
              <option value="">Top level</option>
              {meta.groups.filter((g) => g.kind === kind).map((g) => (
                <option key={g.id} value={g.id}>
                  Inside {g.name}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" disabled={!name.trim()} onClick={() => run(async () => (await post('/admin/project-groups', { name, parent_id: parent || null, kind }), setName(''), await refresh()))}>
              Add
            </button>
          </div>
        </section>
        <section>
          <h3 className="row"><Tag size={17} /> Categories</h3>
          {meta.categories.filter((c) => c.kind === kind).map((c) => (
            <div className="row" key={c.id} style={{ marginBottom: 6 }}>
              <span className="dot" style={{ ['--c' as any]: c.color }} />
              <span className="grow">{c.name}</span>
              <button className="btn btn-sm btn-danger" onClick={() => confirmBox(`Delete the category ${c.name}?`) && run(async () => (await del(`/admin/categories/${c.id}`), await refresh()))}>
                Delete
              </button>
            </div>
          ))}
          <div className="row" style={{ marginTop: 14 }}>
            <input placeholder="Category name" value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 200 }} />
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 44, padding: 2 }} aria-label="Color" />
            <button className="btn btn-primary" disabled={!cat.trim()} onClick={() => run(async () => (await post('/admin/categories', { name: cat, color, kind }), setCat(''), await refresh()))}>
              Add
            </button>
          </div>
        </section>
      </div>
    </>
  );
};

const TemplatesAdmin = () => {
  const { meta, refresh } = useApp();
  const { error, run } = useAsync();
  return (
    <>
      <p className="muted">Built-in templates cannot be removed. Create your own from a project: open its settings and use Templates.</p>
      <Alert>{error}</Alert>
      <table className="grid">
        <tbody>
          {meta.templates.map((t) => (
            <tr key={t.id}>
              <td>
                <b>{t.name}</b>
                <div className="muted">{t.description}</div>
              </td>
              <td>{t.builtin ? <span className="pill">Built in</span> : <span className="pill accent">Custom</span>}</td>
              <td style={{ textAlign: 'right' }}>
                {!t.builtin && (
                  <button className="btn btn-sm btn-danger" onClick={() => confirmBox('Delete this template?') && run(async () => (await del(`/templates/${t.id}`), await refresh()))}>
                    Delete
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

const SiteSettings = () => {
  const [s, setS] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsync();
  useEffect(() => {
    get('/admin/settings').then(setS).catch((e) => (run(async () => { throw e; })));
  }, []);
  if (!s) return <Alert>{error}</Alert>;
  return (
    <>
      <Alert>{error}</Alert>
      <Field label="Site name">
        <input value={s.site_name ?? ''} onChange={(e) => setS({ ...s, site_name: e.target.value })} />
      </Field>
      <Field label="Default theme CSS (applied inside every project, before its own theme)">
        <div className="editor-wrap single" style={{ height: 300 }}>
          <CodeEditor value={s.default_theme_css ?? ''} onChange={(v) => setS({ ...s, default_theme_css: v })} lang="css" />
        </div>
      </Field>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await put('/admin/settings', s), setSaved(true)))}>
        Save
      </button>
      {saved && <span className="muted"> Saved</span>}
    </>
  );
};
