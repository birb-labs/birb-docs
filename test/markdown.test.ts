import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/web/lib/markdown';
import { lineDiff } from '../src/web/lib/diff';

describe('markdown', () => {
  it('does not pass raw html through', () => {
    expect(renderMarkdown('<script>alert(1)</script>')).not.toContain('<script>');
  });
  it('indexes top level blocks', () => {
    const html = renderMarkdown('# A\n\ntext\n\n- x');
    expect(html).toContain('data-b="0"');
    expect(html).toContain('data-b="1"');
    expect(html).toContain('data-b="2"');
  });
  it('renders rich fences as hydration hosts', () => {
    const html = renderMarkdown('```mermaid\nflowchart LR\nA-->B\n```');
    expect(html).toContain('data-kind="mermaid"');
  });
  it('marks runnable code', () => {
    expect(renderMarkdown('```js run\n1+1\n```')).toContain('data-kind="run"');
    expect(renderMarkdown('```js\n1+1\n```')).not.toContain('data-kind="run"');
  });
  it('renders math and callouts', () => {
    expect(renderMarkdown('$x^2$')).toContain('katex');
    expect(renderMarkdown('> [!NOTE]\n> hi')).toContain('callout-note');
  });
  it('resolves page links under the base path', () => {
    expect(renderMarkdown('[a](page:intro)', '/p/demo')).toContain('href="/p/demo/intro"');
  });
});

describe('diff', () => {
  it('marks added and removed lines', () => {
    const d = lineDiff('a\nb', 'a\nc');
    expect(d.map((l) => l.kind)).toEqual(['same', 'del', 'add']);
  });
});
