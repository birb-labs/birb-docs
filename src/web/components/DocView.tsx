import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { headingsOf, renderMarkdown } from '../lib/markdown';
import { hydrateRich } from './Rich';

export interface CommentAnchor {
  block: number;
  quote?: string;
}

export interface CommentRow {
  id: string;
  item_id: string;
  parent_id: string | null;
  author_id: string;
  username: string;
  display_name: string;
  avatar: string | null;
  body: string;
  anchor: string | null;
  resolved: number;
  created_at: number;
  edited_at: number | null;
}

export const parseAnchor = (s: string | null): CommentAnchor | null => {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

interface Props {
  base: string;
  content: string;
  canProxy: boolean;
  comments?: CommentRow[];
  onAnchor?: (a: CommentAnchor) => void;
  onOpenComment?: (id: string) => void;
  focusComment?: string | null;
  head?: React.ReactNode;
}

const highlightQuote = (root: HTMLElement, a: CommentAnchor, id: string) => {
  if (!a.quote) return;
  const block = root.querySelector<HTMLElement>(`[data-b="${a.block}"]`);
  if (!block) return;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest('mark.cmt, .katex')) continue;
    const at = n.data.indexOf(a.quote);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(n, at);
    range.setEnd(n, at + a.quote.length);
    const mark = document.createElement('mark');
    mark.className = 'cmt';
    mark.dataset.c = id;
    range.surroundContents(mark);
    return;
  }
};

export const DocView = ({ base, content, canProxy, comments, onAnchor, onOpenComment, focusComment, head }: Props) => {
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [toc, setToc] = useState<{ id: string; text: string; level: number }[]>([]);
  const [active, setActive] = useState('');
  const [sel, setSel] = useState<{ x: number; y: number; a: CommentAnchor } | null>(null);
  const html = useMemo(() => renderMarkdown(content, base), [content, base]);
  const cbs = useRef({ onAnchor, onOpenComment });
  cbs.current = { onAnchor, onOpenComment };

  useEffect(() => {
    const el = ref.current!;
    el.innerHTML = html;
    setToc(headingsOf(el));
    const cleanup = hydrateRich(el, { canProxy });
    return cleanup;
  }, [html, canProxy]);

  useEffect(() => {
    const el = ref.current!;
    el.querySelectorAll('mark.cmt').forEach((m) => m.replaceWith(...m.childNodes));
    el.normalize();
    for (const c of comments ?? []) {
      if (c.parent_id || c.resolved) continue;
      const a = parseAnchor(c.anchor);
      if (a) highlightQuote(el, a, c.id);
    }
  }, [html, comments]);

  useEffect(() => {
    const el = ref.current!;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      const copy = t.closest<HTMLButtonElement>('button.copy');
      if (copy) {
        navigator.clipboard.writeText(copy.parentElement?.querySelector('code')?.textContent ?? '');
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy'), 1200);
        return;
      }
      const a = t.closest<HTMLAnchorElement>('a[href]');
      const href = a?.getAttribute('href') ?? '';
      if (a && href.startsWith('/') && !a.target && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        nav(href);
        return;
      }
      const add = t.closest<HTMLButtonElement>('button.blk-comment');
      if (add) return cbs.current.onAnchor?.({ block: Number(add.dataset.b) });
      const mark = t.closest<HTMLElement>('mark.cmt');
      if (mark?.dataset.c) cbs.current.onOpenComment?.(mark.dataset.c);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [nav]);

  useEffect(() => {
    if (!onAnchor) return;
    const on = () => {
      const s = getSelection();
      if (!s || s.isCollapsed || !ref.current) return setSel(null);
      const text = s.toString().trim();
      const range = s.getRangeAt(0);
      const startEl = (range.startContainer.nodeType === 3 ? range.startContainer.parentElement : (range.startContainer as HTMLElement))?.closest<HTMLElement>('[data-b]');
      if (!text || !startEl || !ref.current.contains(startEl)) return setSel(null);
      const r = range.getBoundingClientRect();
      setSel({ x: r.right + scrollX, y: r.top + scrollY - 36, a: { block: Number(startEl.dataset.b), quote: text.slice(0, 200).split('\n')[0] } });
    };
    document.addEventListener('mouseup', on);
    document.addEventListener('keyup', on);
    return () => {
      document.removeEventListener('mouseup', on);
      document.removeEventListener('keyup', on);
    };
  }, [onAnchor]);

  useEffect(() => {
    if (!focusComment) return;
    const m = ref.current?.querySelector<HTMLElement>(`mark.cmt[data-c="${focusComment}"]`);
    if (!m) return;
    m.scrollIntoView({ block: 'center', behavior: 'smooth' });
    m.classList.add('flash');
    const t = setTimeout(() => m.classList.remove('flash'), 1600);
    return () => clearTimeout(t);
  }, [focusComment]);

  useEffect(() => {
    if (!toc.length) return;
    const on = () => {
      let cur = toc[0].id;
      for (const h of toc) {
        const el = document.getElementById(h.id);
        if (el && el.getBoundingClientRect().top < 120) cur = h.id;
      }
      setActive(cur);
    };
    on();
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, [toc]);

  useEffect(() => {
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }, [html]);

  return (
    <>
      <div className="main">
        <div className="main-inner">
          {head}
          <div ref={ref} className="doc" data-readonly={onAnchor ? undefined : ''} />
        </div>
      </div>
      <aside className="toc" aria-label="On this page">
        {toc.length > 0 && <h5>On this page</h5>}
        {toc.map((h) => (
          <a key={h.id} href={`#${h.id}`} className={`l${h.level}${active === h.id ? ' on' : ''}`}>
            {h.text}
          </a>
        ))}
      </aside>
      {sel && (
        <button
          className="btn btn-primary btn-sm float-btn"
          style={{ left: sel.x, top: sel.y }}
          onMouseDown={(e) => {
            e.preventDefault();
            onAnchor!(sel.a);
            setSel(null);
            getSelection()?.removeAllRanges();
          }}
        >
          Comment
        </button>
      )}
    </>
  );
};
