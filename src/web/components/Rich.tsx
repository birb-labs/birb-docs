import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { post } from '../lib/api';
import { highlight, unb64 } from '../lib/markdown';
import { runJs, runPython } from '../lib/sandbox';

const useTheme = () => {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'light');
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(document.documentElement.dataset.theme ?? 'light'));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return theme;
};

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const ErrorBox = ({ children }: { children: string }) => <pre className="rich-error">{children}</pre>;

let mermaidSeq = 0;
const Mermaid = ({ src }: { src: string }) => {
  const theme = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    (async () => {
      const { default: mermaid } = await import('mermaid');
      await document.fonts?.ready;
      const family = getComputedStyle(document.body).fontFamily;
      mermaid.initialize({
        startOnLoad: false,
        theme: theme === 'dark' ? 'dark' : 'neutral',
        securityLevel: 'strict',
        fontFamily: family,
        flowchart: { padding: 14, nodeSpacing: 40, rankSpacing: 48, wrappingWidth: 180, curve: 'basis' },
        themeVariables: { fontSize: '14px', fontFamily: family },
      });
      try {
        const { svg } = await mermaid.render(`mmd-${++mermaidSeq}`, src);
        if (live && ref.current) {
          ref.current.innerHTML = svg;
          setError('');
        }
      } catch (e) {
        document.getElementById(`dmmd-${mermaidSeq}`)?.remove();
        if (live) setError(String((e as Error).message ?? e));
      }
    })();
    return () => {
      live = false;
    };
  }, [src, theme]);
  return (
    <>
      <div ref={ref} className="mermaid-out" />
      {error && <ErrorBox>{error}</ErrorBox>}
    </>
  );
};

const PALETTE = ['#5b5bd6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7', '#64748b'];

export const ChartView = ({ config }: { config: any }) => {
  const theme = useTheme();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let chart: { destroy(): void } | undefined;
    let live = true;
    (async () => {
      const { Chart, registerables } = await import('chart.js');
      Chart.register(...registerables);
      if (!live || !ref.current) return;
      const text = cssVar('--fg-muted', theme === 'dark' ? '#a1a1aa' : '#52525b');
      const grid = cssVar('--border', theme === 'dark' ? '#2a2a2e' : '#e4e4e7');
      const cfg = structuredClone(config);
      cfg.data?.datasets?.forEach((d: any, i: number) => {
        const c = PALETTE[i % PALETTE.length];
        d.borderColor ??= c;
        d.backgroundColor ??= ['pie', 'doughnut', 'polarArea'].includes(cfg.type) ? PALETTE : `${c}55`;
      });
      cfg.options = { responsive: true, maintainAspectRatio: false, color: text, ...cfg.options };
      cfg.options.scales ??= ['pie', 'doughnut', 'polarArea', 'radar'].includes(cfg.type) ? undefined : { x: { ticks: { color: text }, grid: { color: grid } }, y: { ticks: { color: text }, grid: { color: grid } } };
      chart = new Chart(ref.current, cfg);
    })();
    return () => {
      live = false;
      chart?.destroy();
    };
  }, [config, theme]);
  return (
    <div className="chart-box">
      <canvas ref={ref} />
    </div>
  );
};

const Chart = ({ src }: { src: string }) => {
  let config: unknown;
  try {
    config = JSON.parse(src);
  } catch (e) {
    return <ErrorBox>{`Invalid chart JSON: ${(e as Error).message}`}</ErrorBox>;
  }
  return <ChartView config={config} />;
};

const Output = ({ logs, result, error, status }: { logs?: string[]; result?: string; error?: string; status?: string }) => (
  <div className="run-out">
    {status && <div className="run-status">{status}</div>}
    {logs?.length ? <pre>{logs.join('\n')}</pre> : null}
    {result !== undefined && <pre className="run-result">{`=> ${result}`}</pre>}
    {error && <pre className="rich-error">{error}</pre>}
  </div>
);

const Run = ({ src, lang }: { src: string; lang: 'js' | 'python' }) => {
  const [code, setCode] = useState(src);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ logs?: string[]; result?: string; error?: string; status?: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setOut({ status: lang === 'python' ? 'Running...' : undefined });
    const res = lang === 'python' ? await runPython(code, (status) => setOut({ status })) : await runJs(code);
    setOut(res);
    setBusy(false);
  };
  const rows = Math.min(24, Math.max(3, code.split('\n').length));
  return (
    <div className="runbox">
      <div className="runbox-bar">
        <span className="code-lang">{lang === 'python' ? 'python' : 'javascript'} (runs in your browser)</span>
        <button className="btn btn-sm btn-primary" onClick={run} disabled={busy} type="button">
          {busy ? 'Running...' : 'Run'}
        </button>
        <button className="btn btn-sm" onClick={() => (setCode(src), setOut(null))} type="button">
          Reset
        </button>
      </div>
      <textarea className="runbox-code" value={code} rows={rows} spellCheck={false} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
      {out && <Output {...out} />}
    </div>
  );
};

interface ApiState {
  method: string;
  url: string;
  headers: string;
  body: string;
}

const parseApi = (src: string): ApiState => {
  const [first = '', ...rest] = src.split('\n');
  const m = first.trim().match(/^([A-Za-z]+)\s+(\S+)/);
  const blank = rest.findIndex((l) => l.trim() === '');
  const headerLines = blank === -1 ? rest : rest.slice(0, blank);
  const body = blank === -1 ? '' : rest.slice(blank + 1).join('\n');
  return { method: (m?.[1] ?? 'GET').toUpperCase(), url: m?.[2] ?? '', headers: headerLines.filter((l) => l.includes(':')).join('\n'), body };
};

const Api = ({ src, canProxy }: { src: string; canProxy: boolean }) => {
  const [s, setS] = useState(() => parseApi(src));
  const [viaProxy, setViaProxy] = useState(canProxy);
  const [res, setRes] = useState<{ status: number; statusText: string; ms: number; headers: Record<string, string>; body: string; truncated?: boolean } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    setError('');
    setRes(null);
    const headers: Record<string, string> = {};
    for (const line of s.headers.split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    try {
      if (viaProxy) setRes(await post('/proxy', { url: s.url, method: s.method, headers, body: s.body || undefined }));
      else {
        const t = performance.now();
        const r = await fetch(s.url, { method: s.method, headers, body: ['GET', 'HEAD'].includes(s.method) ? undefined : s.body || undefined, credentials: 'omit' });
        setRes({ status: r.status, statusText: r.statusText, ms: Math.round(performance.now() - t), headers: Object.fromEntries(r.headers), body: await r.text() });
      }
    } catch (e) {
      setError(viaProxy ? String((e as Error).message) : `${(e as Error).message}. The server may not allow requests from this site (CORS); try the proxy.`);
    }
    setBusy(false);
  };

  let pretty = res?.body ?? '';
  try {
    pretty = JSON.stringify(JSON.parse(pretty), null, 2);
  } catch {
    /* not JSON */
  }
  return (
    <div className="apibox">
      <div className="api-line">
        <select value={s.method} onChange={(e) => setS({ ...s, method: e.target.value })} aria-label="Method">
          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input value={s.url} onChange={(e) => setS({ ...s, url: e.target.value })} spellCheck={false} aria-label="URL" />
        <button className="btn btn-primary" onClick={send} disabled={busy || !s.url} type="button">
          {busy ? 'Sending...' : 'Send'}
        </button>
      </div>
      <div className="api-cols">
        <label>
          Headers
          <textarea value={s.headers} rows={3} spellCheck={false} onChange={(e) => setS({ ...s, headers: e.target.value })} placeholder="Name: value" />
        </label>
        <label>
          Body
          <textarea value={s.body} rows={3} spellCheck={false} onChange={(e) => setS({ ...s, body: e.target.value })} />
        </label>
      </div>
      <label className="api-proxy">
        <input type="checkbox" checked={viaProxy} disabled={!canProxy} onChange={(e) => setViaProxy(e.target.checked)} /> Send through the Birb Docs proxy (avoids CORS errors; signed-in users only)
      </label>
      {error && <ErrorBox>{error}</ErrorBox>}
      {res && (
        <div className="api-res">
          <div className="api-meta">
            <span className={`pill ${res.status < 400 ? 'ok' : 'bad'}`}>{res.status} {res.statusText}</span>
            <span>{res.ms} ms</span>
            {res.truncated && <span>truncated at 1 MB</span>}
          </div>
          <details>
            <summary>Response headers</summary>
            <pre>{Object.entries(res.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
          </details>
          <pre className="api-body" dangerouslySetInnerHTML={{ __html: highlight(pretty, 'json') }} />
        </div>
      )}
    </div>
  );
};

interface SimSpec {
  title?: string;
  params: Record<string, { min: number; max: number; step?: number; value: number; label?: string }>;
  code: string;
  x?: { label?: string };
  y?: { label?: string };
  type?: 'line' | 'scatter' | 'bar';
}

const Sim = ({ src }: { src: string }) => {
  let spec: SimSpec;
  try {
    spec = JSON.parse(src);
  } catch (e) {
    return <ErrorBox>{`Invalid simulator JSON: ${(e as Error).message}`}</ErrorBox>;
  }
  return <SimInner spec={spec} />;
};

const SimInner = ({ spec }: { spec: SimSpec }) => {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(spec.params ?? {}).map(([k, p]) => [k, p.value])));
  const [config, setConfig] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = await runJs(spec.code, values, 5000);
      if (!live) return;
      if (r.error) return setError(r.error);
      const v = r.value as { x?: number[]; series?: { label?: string; y: number[] }[] } | undefined;
      if (!v?.x || !v.series) return setError('The simulator code must return { x: number[], series: [{ label, y: number[] }] }');
      setError('');
      const type = spec.type ?? 'line';
      setConfig({
        type,
        data: { labels: v.x.map((n) => +n.toFixed(4)), datasets: v.series.map((s) => ({ label: s.label ?? '', data: type === 'scatter' ? v.x!.map((x, i) => ({ x, y: s.y[i] })) : s.y, pointRadius: 0, tension: 0.2 })) },
        options: {
          animation: false,
          scales: { x: { title: { display: !!spec.x?.label, text: spec.x?.label }, ...(type === 'scatter' ? { type: 'linear' } : {}) }, y: { title: { display: !!spec.y?.label, text: spec.y?.label } } },
        },
      });
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [values, spec]);
  return (
    <div className="simbox">
      {spec.title && <div className="sim-title">{spec.title}</div>}
      <div className="sim-params">
        {Object.entries(spec.params ?? {}).map(([k, p]) => (
          <label key={k}>
            <span>
              {p.label ?? k}: <b>{values[k]}</b>
            </span>
            <input type="range" min={p.min} max={p.max} step={p.step ?? (p.max - p.min) / 100} value={values[k]} onChange={(e) => setValues({ ...values, [k]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {config && <ChartView config={config} />}
    </div>
  );
};

const Demo = ({ src }: { src: string }) => {
  const [height, setHeight] = useState(240);
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && typeof e.data?.demoHeight === 'number') setHeight(Math.min(900, Math.max(80, e.data.demoHeight)));
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, []);
  const doc = `<!doctype html><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;margin:12px;color:#151515;background:#fff}</style>${src}<script>new ResizeObserver(()=>parent.postMessage({demoHeight:document.documentElement.scrollHeight},'*')).observe(document.documentElement)</script>`;
  return <iframe ref={ref} className="demo-frame" sandbox="allow-scripts" srcDoc={doc} style={{ height }} title="Interactive demo" />;
};

export const hydrateRich = (root: HTMLElement, opts: { canProxy: boolean }) => {
  const roots: Root[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('.rich[data-kind]')) {
    const src = unb64(el.dataset.src ?? '');
    const kind = el.dataset.kind;
    const host = document.createElement('div');
    host.className = `rich-body rich-${kind}`;
    el.querySelector('.rich-fallback')?.remove();
    el.appendChild(host);
    const r = createRoot(host);
    roots.push(r);
    r.render(
      kind === 'mermaid' ? <Mermaid src={src} /> : kind === 'chart' ? <Chart src={src} /> : kind === 'api' ? <Api src={src} canProxy={opts.canProxy} /> : kind === 'sim' ? <Sim src={src} /> : kind === 'demo' ? <Demo src={src} /> : <Run src={src} lang={el.dataset.lang === 'python' ? 'python' : 'js'} />,
    );
  }
  return () => {
    setTimeout(() => roots.forEach((r) => r.unmount()));
  };
};
