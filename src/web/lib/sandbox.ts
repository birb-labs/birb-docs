const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.29.3/full/';

const COMMON = `
const fmt = (v) => { if (typeof v === 'string') return v; try { return JSON.stringify(v, null, 2) ?? String(v); } catch { return String(v); } };
const makeConsole = (logs) => { const w = (...a) => logs.push(a.map(fmt).join(' ')); return { log: w, info: w, warn: (...a) => w('[warn]', ...a), error: (...a) => w('[error]', ...a), table: w, dir: w }; };
`;

const JS_PAGE = `<!doctype html><meta charset="utf-8"><script>${COMMON}
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
addEventListener('message', async (e) => {
  const { id, code, args } = e.data;
  const logs = [];
  try {
    const names = Object.keys(args || {});
    const fn = new AsyncFunction(...names, 'console', code);
    const result = await fn(...names.map((n) => args[n]), makeConsole(logs));
    parent.postMessage({ id, logs, result: result === undefined ? undefined : fmt(result), value: result }, '*');
  } catch (err) {
    parent.postMessage({ id, logs, error: String((err && err.stack) || err) }, '*');
  }
});
parent.postMessage({ ready: true }, '*');
</script>`;

const PY_PAGE = `<!doctype html><meta charset="utf-8"><script src="${PYODIDE}pyodide.js"></script><script>${COMMON}
let py;
addEventListener('message', async (e) => {
  const { id, code } = e.data;
  const logs = [];
  try {
    if (!py) { parent.postMessage({ id, status: 'Loading Python runtime...' }, '*'); py = await loadPyodide({ indexURL: '${PYODIDE}' }); }
    py.setStdout({ batched: (s) => logs.push(s) });
    py.setStderr({ batched: (s) => logs.push('[stderr] ' + s) });
    await py.loadPackagesFromImports(code);
    const result = await py.runPythonAsync(code);
    parent.postMessage({ id, logs, result: result === undefined || result === null ? undefined : String(result) }, '*');
  } catch (err) {
    parent.postMessage({ id, logs, error: String((err && err.message) || err) }, '*');
  }
});
parent.postMessage({ ready: true }, '*');
</script>`;

export interface RunResult {
  logs: string[];
  result?: string;
  value?: unknown;
  error?: string;
}

interface Sandbox {
  frame: HTMLIFrameElement;
  ready: Promise<void>;
}

const persistent: Record<string, Sandbox | undefined> = {};

const create = (html: string): Sandbox => {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.display = 'none';
  frame.srcdoc = html;
  const ready = new Promise<void>((resolve) => {
    const on = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data?.ready) {
        removeEventListener('message', on);
        resolve();
      }
    };
    addEventListener('message', on);
  });
  document.body.appendChild(frame);
  return { frame, ready };
};

const call = async (sb: Sandbox, payload: Record<string, unknown>, timeout: number, onStatus?: (s: string) => void): Promise<RunResult> => {
  await sb.ready;
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    let timer = setTimeout(done, timeout, { logs: [], error: `Stopped after ${timeout / 1000}s` });
    const on = (e: MessageEvent) => {
      if (e.source !== sb.frame.contentWindow || e.data?.id !== id) return;
      if (e.data.status) {
        onStatus?.(e.data.status);
        clearTimeout(timer);
        timer = setTimeout(done, 90_000, { logs: [], error: 'The Python runtime took too long to load' });
        return;
      }
      done(e.data);
    };
    function done(r: RunResult & { error?: string }) {
      clearTimeout(timer);
      removeEventListener('message', on);
      resolve(r);
    }
    addEventListener('message', on);
    sb.frame.contentWindow?.postMessage({ id, ...payload }, '*');
  });
};

export const runJs = async (code: string, args: Record<string, unknown> = {}, timeout = 10_000): Promise<RunResult> => {
  const sb = create(JS_PAGE);
  try {
    return await call(sb, { code, args }, timeout);
  } finally {
    sb.frame.remove();
  }
};

export const runPython = async (code: string, onStatus?: (s: string) => void): Promise<RunResult> => {
  persistent.py ??= create(PY_PAGE);
  const sb = persistent.py;
  const out = await call(sb, { code }, 120_000, onStatus);
  if (out.error?.startsWith('Stopped after')) {
    sb.frame.remove();
    persistent.py = undefined;
  }
  return out;
};
