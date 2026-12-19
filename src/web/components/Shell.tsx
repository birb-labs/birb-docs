import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get, post, RANK } from '../lib/api';
import { useApp } from '../lib/app';
import { Avatar, Menu } from './ui';
import { Box, Cpu, Folder, Laptop, Logout, Monitor, Moon, Search as SearchIcon, Shield, Sun, User as UserIcon } from './icons';
import type { ThemePref } from '../lib/app';

export const Logo = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect width="24" height="24" rx="6" fill="var(--accent)" />
    <path d="M7 6h6a4 4 0 0 1 0 8H7zM7 14h7a3 3 0 0 1 0 6H7z" fill="var(--accent-fg)" fillRule="evenodd" opacity=".95" />
  </svg>
);

const Search = ({ onClose }: { onClose: () => void }) => {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    if (q.trim().length < 2) return setRows([]);
    const t = setTimeout(() => get(`/search?q=${encodeURIComponent(q)}`).then((r) => (setRows(r), setSel(0))).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q]);
  const go = (r: any) => {
    nav(r.kind === 'file' ? `/p/${r.project_slug}/files/${r.slug}` : `/p/${r.project_slug}/${r.slug}`);
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <input
          ref={ref}
          type="search"
          placeholder="Search pages and files"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') setSel(Math.min(rows.length - 1, sel + 1));
            if (e.key === 'ArrowUp') setSel(Math.max(0, sel - 1));
            if (e.key === 'Enter' && rows[sel]) go(rows[sel]);
          }}
        />
        <div style={{ marginTop: 10, maxHeight: '50vh', overflow: 'auto' }}>
          {rows.map((r, i) => (
            <div key={r.id} className={`ver${i === sel ? ' on' : ''}`} onClick={() => go(r)} style={{ display: 'block' }}>
              <b>{r.title}</b> <span className="muted">in {r.project_name}</span>
              <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {String(r.snippet ?? '').replace(/\s+/g, ' ')}
              </div>
            </div>
          ))}
          {q.trim().length >= 2 && !rows.length && <div className="muted">No results</div>}
        </div>
      </div>
    </div>
  );
};

export const ThemeSwitch = ({ value, onChange }: { value: ThemePref; onChange: (t: ThemePref) => void }) => (
  <div className="seg" role="radiogroup" aria-label="Theme">
    {([['system', Monitor, 'System'], ['light', Sun, 'Light'], ['dark', Moon, 'Dark']] as const).map(([k, Icon, label]) => (
      <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)} role="radio" aria-checked={value === k} aria-label={label} title={label}>
        <Icon size={15} />
      </button>
    ))}
  </div>
);

export const Shell = () => {
  const { me, theme, setTheme, refreshMe } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching(true);
      }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);
  useEffect(() => {
    if (me?.user.must_change_password && !loc.pathname.startsWith('/profile')) nav('/profile?force=1', { replace: true });
  }, [me?.user.must_change_password, loc.pathname, nav]);
  useEffect(() => {
    const mark = () => {
      document.querySelectorAll<HTMLElement>('input:not([type=password]):not([data-bwignore]), textarea:not([data-bwignore])').forEach((el) => {
        if (el.closest('[data-allow-autofill]')) return;
        el.setAttribute('data-bwignore', 'true');
        el.setAttribute('data-lpignore', 'true');
        el.setAttribute('data-1p-ignore', 'true');
        el.setAttribute('autocomplete', 'off');
      });
    };
    mark();
    const obs = new MutationObserver(mark);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  if (!me) return null;
  const u = me.user;
  const logout = async () => {
    await post('/auth/logout').catch(() => {});
    await refreshMe();
    nav('/login');
  };
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <Logo /> Birb Docs
        </Link>
        <nav className="sections" aria-label="Sections">
          {([['/', 'Projects', Folder], ['/tech', 'Technologies', Cpu], ['/devices', 'Devices', Laptop], ['/third-party', 'Third-party', Box]] as const).map(([to, label, Icon]) => (
            <Link key={to} to={to} className={(to === '/' ? loc.pathname === '/' || loc.pathname.startsWith('/p/') : loc.pathname.startsWith(to)) ? 'on' : ''}>
              <Icon size={15} /> <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="grow" />
        <button className="btn" onClick={() => setSearching(true)} aria-label="Search">
          <SearchIcon size={14} /> Search <span className="muted">Ctrl K</span>
        </button>
        <ThemeSwitch value={theme} onChange={setTheme} />
        <Menu trigger={<><Avatar user={u} /> {u.display_name || u.username}</>}>
          {(close) => (
            <>
              <Link to="/profile" onClick={close}><UserIcon size={15} /> Profile and security</Link>
              {RANK[u.role] >= RANK.admin && <Link to="/admin" onClick={close}><Shield size={15} /> Administration</Link>}
              <hr />
              <button onClick={logout}><Logout size={15} /> Sign out</button>
            </>
          )}
        </Menu>
      </header>
      <Outlet />
      {searching && <Search onClose={() => setSearching(false)} />}
    </>
  );
};
