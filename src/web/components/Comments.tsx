import { useEffect, useState } from 'react';
import { ago, del, get, patch, post } from '../lib/api';
import { useApp } from '../lib/app';
import { parseAnchor, type CommentAnchor, type CommentRow } from './DocView';
import { Alert, Avatar, confirmBox, useAsync } from './ui';

interface Props {
  project: string;
  itemId: string;
  canManage: boolean;
  canWrite: boolean;
  draft: CommentAnchor | null;
  clearDraft: () => void;
  rows: CommentRow[];
  reload: () => void;
  onClose: () => void;
  onFocus: (id: string) => void;
}

const Row = ({ c, onChange, canManage, project }: { c: CommentRow; onChange: () => void; canManage: boolean; project: string }) => {
  const { me } = useApp();
  const { run } = useAsync();
  return (
    <div className="cmt-item">
      <div className="cmt-head">
        <Avatar user={c} size={24} />
        <b>{c.display_name || c.username}</b>
        <span>{ago(c.created_at)}</span>
        <span className="grow" />
        {(c.author_id === me?.user.id || canManage) && (
          <button className="btn btn-sm btn-ghost btn-danger" onClick={() => confirmBox('Delete this comment?') && run(async () => (await del(`/projects/${project}/comments/${c.id}`), onChange()))}>
            Delete
          </button>
        )}
      </div>
      <div className="cmt-body">{c.body}</div>
    </div>
  );
};

export const CommentsPanel = ({ project, itemId, canManage, canWrite, draft, clearDraft, rows, reload, onClose, onFocus }: Props) => {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [show, setShow] = useState<'open' | 'all'>('open');
  const { busy, error, run } = useAsync();
  useEffect(() => {
    if (draft) setReplyTo(null);
  }, [draft]);

  const roots = rows.filter((c) => !c.parent_id && (show === 'all' || !c.resolved));
  const send = () =>
    run(async () => {
      await post(`/projects/${project}/comments`, { item_id: itemId, body: text, parent_id: replyTo ?? undefined, anchor: replyTo ? undefined : (draft ?? undefined) });
      setText('');
      setReplyTo(null);
      clearDraft();
      reload();
    });

  const quoteBlock = (a: CommentAnchor | null) =>
    a ? (
      <div className="quote">{a.quote ? `"${a.quote}"` : `Block ${a.block + 1}`}</div>
    ) : null;

  return (
    <aside className="drawer" aria-label="Comments">
      <div className="drawer-head">
        <h3>Comments</h3>
        <select value={show} onChange={(e) => setShow(e.target.value as any)} style={{ width: 'auto' }}>
          <option value="open">Open</option>
          <option value="all">All</option>
        </select>
        <button className="btn btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="drawer-body">
        <Alert>{error}</Alert>
        {roots.length === 0 && !draft && <div className="muted">No comments on this page. Select text or use the + on a block to start one.</div>}
        {roots.map((c) => {
          const a = parseAnchor(c.anchor);
          const replies = rows.filter((r) => r.parent_id === c.id);
          return (
            <div key={c.id} className={`thread${c.resolved ? ' resolved' : ''}`}>
              <div onClick={() => onFocus(c.id)}>{quoteBlock(a)}</div>
              <Row c={c} project={project} canManage={canManage} onChange={reload} />
              {replies.map((r) => (
                <div key={r.id} style={{ marginLeft: 16 }}>
                  <Row c={r} project={project} canManage={canManage} onChange={reload} />
                </div>
              ))}
              {canWrite && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="btn btn-sm" onClick={() => (setReplyTo(c.id), clearDraft())}>
                    Reply
                  </button>
                  <button className="btn btn-sm" onClick={() => run(async () => (await patch(`/projects/${project}/comments/${c.id}`, { resolved: !c.resolved }), reload()))}>
                    {c.resolved ? 'Reopen' : 'Resolve'}
                  </button>
                </div>
              )}
              {replyTo === c.id && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Replying below</div>}
            </div>
          );
        })}
      </div>
      {canWrite && (
        <div style={{ padding: 14, borderTop: '1px solid var(--border)' }}>
          {draft && (
            <div className="row" style={{ marginBottom: 6 }}>
              <div className="grow">{quoteBlock(draft)}</div>
              <button className="btn btn-sm btn-ghost" onClick={clearDraft}>
                Remove
              </button>
            </div>
          )}
          {replyTo && (
            <div className="row" style={{ marginBottom: 6 }}>
              <span className="muted grow">Reply to thread</span>
              <button className="btn btn-sm btn-ghost" onClick={() => setReplyTo(null)}>
                Cancel
              </button>
            </div>
          )}
          <textarea rows={3} placeholder="Write a comment" value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: 'inherit', fontSize: 14 }} />
          <div className="modal-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={send}>
              Comment
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};

export const useComments = (project: string, itemId: string | undefined) => {
  const [rows, setRows] = useState<CommentRow[]>([]);
  const reload = () => {
    if (itemId) get(`/projects/${project}/comments?item=${itemId}`).then(setRows).catch(() => setRows([]));
  };
  useEffect(reload, [project, itemId]);
  return { rows, reload };
};
