import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, drawSelection, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { defaultHighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { css } from '@codemirror/lang-css';
import { oneDark } from '@codemirror/theme-one-dark';

export interface EditorHandle {
  insert(text: string): void;
  wrap(before: string, after: string): void;
}

interface Props {
  value: string;
  lang: 'markdown' | 'css' | 'plain';
  onChange: (v: string) => void;
  onSave?: () => void;
}

const isDark = () => document.documentElement.dataset.theme === 'dark';

export const CodeEditor = forwardRef<EditorHandle, Props>(({ value, lang, onChange, onSave }, handle) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, onSave });
  cb.current = { onChange, onSave };
  const themeCompartment = useRef(new Compartment());

  useEffect(() => {
    const view0 = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          EditorView.lineWrapping,
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          lang === 'markdown' ? markdown() : lang === 'css' ? css() : [],
          themeCompartment.current.of(isDark() ? oneDark : []),
          keymap.of([
            { key: 'Mod-s', run: () => (cb.current.onSave?.(), true) },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.updateListener.of((u) => u.docChanged && cb.current.onChange(u.state.doc.toString())),
          EditorView.theme({ '&': { height: '100%', fontSize: '13.5px' }, '.cm-scroller': { fontFamily: 'var(--mono)' } }),
        ],
      }),
    });
    view.current = view0;
    const obs = new MutationObserver(() => view0.dispatch({ effects: themeCompartment.current.reconfigure(isDark() ? oneDark : []) }));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      obs.disconnect();
      view0.destroy();
    };
  }, [lang]);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useImperativeHandle(handle, () => ({
    insert(text) {
      const v = view.current!;
      const { from, to } = v.state.selection.main;
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
      v.focus();
    },
    wrap(before, after) {
      const v = view.current!;
      const { from, to } = v.state.selection.main;
      const sel = v.state.sliceDoc(from, to);
      v.dispatch({ changes: { from, to, insert: before + sel + after }, selection: { anchor: from + before.length, head: from + before.length + sel.length } });
      v.focus();
    },
  }));

  return <div ref={host} className="cm-host" />;
});
