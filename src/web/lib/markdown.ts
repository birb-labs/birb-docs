import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import lua from 'highlight.js/lib/languages/lua';
import markdownLang from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import katex from 'katex';
import MarkdownIt from 'markdown-it';
import anchor from 'markdown-it-anchor';

const LANGS: [string, unknown, string[]?][] = [
  ['bash', bash, ['sh', 'shell', 'zsh']],
  ['css', css],
  ['diff', diff],
  ['ini', ini, ['toml']],
  ['javascript', javascript, ['js', 'jsx']],
  ['json', json, ['jsonc']],
  ['lua', lua],
  ['markdown', markdownLang, ['md']],
  ['python', python, ['py']],
  ['rust', rust, ['rs']],
  ['sql', sql],
  ['typescript', typescript, ['ts', 'tsx']],
  ['xml', xml, ['html', 'svg']],
  ['yaml', yaml, ['yml']],
];
for (const [name, def, aliases] of LANGS) {
  hljs.registerLanguage(name, def as never);
  if (aliases) hljs.registerAliases(aliases, { languageName: name });
}

export const RICH = new Set(['mermaid', 'chart', 'api', 'sim', 'demo']);
const RUNNABLE = new Set(['js', 'javascript', 'python', 'py']);

export const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
export const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const highlight = (code: string, lang: string) => {
  try {
    if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  } catch {
    /* fall through */
  }
  return esc(code);
};

const mathInline = (state: any, silent: boolean) => {
  const src: string = state.src;
  const start = state.pos;
  if (src[start] !== '$' || src[start + 1] === '$' || src[start + 1] === ' ') return false;
  let end = start + 1;
  while ((end = src.indexOf('$', end)) !== -1) {
    if (src[end - 1] !== '\\') break;
    end++;
  }
  if (end === -1 || end === start + 1 || src[end - 1] === ' ') return false;
  if (!silent) {
    const t = state.push('math_inline', 'math', 0);
    t.content = src.slice(start + 1, end);
  }
  state.pos = end + 1;
  return true;
};

const mathBlock = (state: any, startLine: number, endLine: number, silent: boolean) => {
  const first = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
  if (!first.startsWith('$$')) return false;
  if (silent) return true;
  let line = startLine;
  let content = first.slice(2);
  let closed = false;
  if (content.trimEnd().endsWith('$$') && content.trim().length > 2) {
    content = content.trimEnd().slice(0, -2);
    closed = true;
  }
  while (!closed && ++line < endLine) {
    const text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
    if (text.trimEnd().endsWith('$$')) {
      content += `\n${text.trimEnd().slice(0, -2)}`;
      closed = true;
    } else content += `\n${text}`;
  }
  state.line = line + 1;
  const t = state.push('math_block', 'math', 0);
  t.block = true;
  t.content = content;
  t.map = [startLine, state.line];
  return true;
};

const tex = (src: string, displayMode: boolean) => katex.renderToString(src, { displayMode, throwOnError: false, trust: false, output: 'htmlAndMathml' });

const CALLOUT = /^\[!(NOTE|TIP|WARNING|IMPORTANT|DANGER)\]\s*/i;

export const createMarkdown = () => {
  const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
  md.use(anchor, { slugify: (s: string) => s.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') });
  md.inline.ruler.after('escape', 'math_inline', mathInline);
  md.block.ruler.before('fence', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules.math_inline = (tokens, i) => tex(tokens[i].content, false);
  md.renderer.rules.math_block = (tokens, i) => `<div class="math-block" data-b="${tokens[i].attrGet('data-b') ?? ''}">${tex(tokens[i].content, true)}</div>`;

  md.core.ruler.push('block_index', (state) => {
    let n = 0;
    for (const t of state.tokens) {
      if (t.level === 0 && t.nesting >= 0 && (t.block || t.nesting === 1)) t.attrSet('data-b', String(n++));
    }
  });

  md.core.ruler.push('callouts', (state) => {
    const toks = state.tokens;
    for (let i = 0; i < toks.length - 2; i++) {
      if (toks[i].type !== 'blockquote_open' || toks[i + 1].type !== 'paragraph_open') continue;
      const inline = toks[i + 2];
      const m = inline.content.match(CALLOUT);
      if (!m) continue;
      toks[i].attrJoin('class', `callout callout-${m[1].toLowerCase()}`);
      toks[i].attrSet('data-title', m[1][0] + m[1].slice(1).toLowerCase());
      inline.content = inline.content.replace(CALLOUT, '');
      const first = inline.children?.[0];
      if (first?.type === 'text') first.content = first.content.replace(CALLOUT, '');
    }
  });

  md.renderer.rules.fence = (tokens, i) => {
    const t = tokens[i];
    const info = t.info.trim();
    const [lang = '', ...flags] = info.split(/\s+/);
    const b = t.attrGet('data-b') ?? '';
    const code = t.content.replace(/\n$/, '');
    const key = lang.toLowerCase();
    const comment = `<button class="blk-comment" data-b="${b}" title="Comment on this block" type="button">+</button>`;
    if (RICH.has(key)) return `<div class="rich" data-b="${b}" data-kind="${key}" data-src="${b64(code)}">${comment}<pre class="rich-fallback"><code>${esc(code)}</code></pre></div>\n`;
    if (RUNNABLE.has(key) && flags.includes('run')) return `<div class="rich" data-b="${b}" data-kind="run" data-lang="${key.startsWith('p') ? 'python' : 'js'}" data-src="${b64(code)}">${comment}<pre class="rich-fallback"><code>${esc(code)}</code></pre></div>\n`;
    const label = lang ? `<span class="code-lang">${esc(lang)}</span>` : '';
    return `<div class="code" data-b="${b}">${comment}${label}<button class="copy" type="button" aria-label="Copy code">Copy</button><pre><code class="hljs language-${esc(lang)}">${highlight(code, key)}</code></pre></div>\n`;
  };

  const defaultTableOpen = md.renderer.rules.table_open;
  md.renderer.rules.table_open = (tokens, i, o, env, self) => `<div class="table-wrap" data-b="${tokens[i].attrGet('data-b') ?? ''}"><button class="blk-comment" data-b="${tokens[i].attrGet('data-b') ?? ''}" title="Comment on this table" type="button">+</button>${defaultTableOpen ? defaultTableOpen(tokens, i, o, env, self) : '<table>'}`;
  md.renderer.rules.table_close = () => '</table></div>';

  const defaultLink = md.renderer.rules.link_open ?? ((tokens, i, o, _e, self) => self.renderToken(tokens, i, o));
  md.renderer.rules.link_open = (tokens, i, o, env: any, self) => {
    const t = tokens[i];
    const href = String(t.attrGet('href') ?? '');
    if (href.startsWith('page:')) t.attrSet('href', `${env?.base ?? ''}/${href.slice(5)}`);
    else if (/^https?:/i.test(href)) {
      t.attrSet('target', '_blank');
      t.attrSet('rel', 'noopener noreferrer');
    }
    return defaultLink(tokens, i, o, env, self);
  };

  return md;
};

const md = createMarkdown();
export const renderMarkdown = (src: string, base?: string) => md.render(src, { base });

export const headingsOf = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('h2[id], h3[id]')].map((h) => ({ id: h.id, text: h.textContent?.replace(/#$/, '') ?? '', level: Number(h.tagName[1]) }));
