import React, { useMemo } from 'react';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { xml } from '@codemirror/lang-xml';
import { oneDark } from '@codemirror/theme-one-dark';
import { useStore } from '../store.js';

const langs = { json: () => json(), javascript: () => javascript(), html: () => html(), xml: () => xml() };

export default function CodeEditor({ value, onChange, language = 'text', readOnly = false, placeholder, wrap = true, minHeight }) {
  const theme = useStore((s) => s.settings.theme);
  const extensions = useMemo(() => {
    const ex = [];
    if (langs[language]) ex.push(langs[language]());
    if (wrap) ex.push(EditorView.lineWrapping);
    return ex;
  }, [language, wrap]);
  return (
    <div className="code-editor">
      <CodeMirror
        value={value ?? ''}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        height="100%"
        minHeight={minHeight}
        theme={theme === 'light' ? 'light' : oneDark}
        extensions={extensions}
        placeholder={placeholder}
        basicSetup={{ foldGutter: true, highlightActiveLine: !readOnly, autocompletion: !readOnly, tabSize: 2 }}
      />
    </div>
  );
}
