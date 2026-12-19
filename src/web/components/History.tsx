import { useEffect, useState } from 'react';
import { ago, get, post } from '../lib/api';
import { lineDiff } from '../lib/diff';
import { Alert, confirmBox, useAsync } from './ui';

interface Props {
  project: string;
  itemId: string;
  current: string;
  canWrite: boolean;
  onRestored: () => void;
  onClose: () => void;
}

export const HistoryPanel = ({ project, itemId, current, canWrite, onRestored, onClose }: Props) => {
  const [versions, setVersions] = useState<any[]>([]);
  const [picked, setPicked] = useState<any | null>(null);
  const { busy, error, run } = useAsync();
  useEffect(() => {
    get(`/projects/${project}/items/${itemId}/history`).then(setVersions).catch(() => {});
  }, [project, itemId, current]);
  const pick = (id: number) => run(async () => setPicked(await get(`/projects/${project}/versions/${id}`)));
  const diff = picked ? lineDiff(picked.content ?? '', current) : [];
  return (
    <aside className="drawer" style={{ width: 'min(560px, 100%)' }} aria-label="History">
      <div className="drawer-head">
        <h3>History</h3>
        <button className="btn btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="drawer-body">
        <Alert>{error}</Alert>
        {versions.map((v) => (
          <div key={v.id} className={`ver${picked?.id === v.id ? ' on' : ''}`} onClick={() => pick(v.id)}>
            <div className="grow">
              <div>{v.deleted ? 'Deleted' : v.message || v.title}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {v.author ?? 'unknown'}, {ago(v.created_at)}
              </div>
            </div>
          </div>
        ))}
        {picked && (
          <div style={{ marginTop: 14 }}>
            <div className="row" style={{ marginBottom: 8 }}>
              <b className="grow">Changes from this version to the current text</b>
              {canWrite && (
                <button
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() =>
                    confirmBox('Restore this version? The current text stays in the history.') &&
                    run(async () => {
                      await post(`/projects/${project}/versions/${picked.id}/restore`);
                      setPicked(null);
                      onRestored();
                    })
                  }
                >
                  Restore
                </button>
              )}
            </div>
            <div className="diff">
              {diff.map((l, i) => (
                <div key={i} className={l.kind === 'same' ? '' : l.kind}>
                  {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}
                  {l.text}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
