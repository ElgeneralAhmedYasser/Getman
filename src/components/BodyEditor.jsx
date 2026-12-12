import React from 'react';
import KeyValueEditor from './KeyValueEditor.jsx';
import CodeEditor from './CodeEditor.jsx';
import { toast } from '../store.js';

const MODES = [['none', 'none'], ['formdata', 'form-data'], ['urlencoded', 'x-www-form-urlencoded'], ['raw', 'raw'], ['binary', 'binary'], ['graphql', 'GraphQL']];
const LANGS = [['json', 'JSON'], ['text', 'Text'], ['javascript', 'JavaScript'], ['html', 'HTML'], ['xml', 'XML']];

export default function BodyEditor({ body, onChange }) {
  const set = (patch) => onChange({ ...body, ...patch });
  const pickFile = () => window.getman.pickFile();

  const beautify = () => {
    if (body.mode === 'raw' && body.rawLanguage === 'json') {
      try { set({ raw: JSON.stringify(JSON.parse(body.raw), null, 2) }); } catch (e) { toast('Invalid JSON: ' + e.message, 'error'); }
    } else if (body.mode === 'graphql') {
      try { if (body.graphql.variables?.trim()) set({ graphql: { ...body.graphql, variables: JSON.stringify(JSON.parse(body.graphql.variables), null, 2) } }); } catch (e) { toast('Invalid JSON: ' + e.message, 'error'); }
    }
  };

  return (
    <div className="body-editor">
      <div className="body-modes">
        {MODES.map(([m, label]) => (
          <label key={m} className={`radio ${body.mode === m ? 'on' : ''}`}>
            <input type="radio" checked={body.mode === m} onChange={() => set({ mode: m })} /> {label}
          </label>
        ))}
        {body.mode === 'raw' && (
          <select className="lang-select" value={body.rawLanguage || 'json'} onChange={(e) => set({ rawLanguage: e.target.value })}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
        {((body.mode === 'raw' && body.rawLanguage === 'json') || body.mode === 'graphql') && <button className="link-btn" onClick={beautify}>Beautify</button>}
      </div>

      <div className="body-content">
        {body.mode === 'none' && <div className="empty-hint">This request does not have a body</div>}
        {body.mode === 'raw' && <CodeEditor value={body.raw} onChange={(v) => set({ raw: v })} language={body.rawLanguage} />}
        {body.mode === 'urlencoded' && <div className="scroll"><KeyValueEditor rows={body.urlencoded} onChange={(rows) => set({ urlencoded: rows })} /></div>}
        {body.mode === 'formdata' && <div className="scroll"><KeyValueEditor rows={body.formdata} onChange={(rows) => set({ formdata: rows })} fileColumn onPickFile={pickFile} /></div>}
        {body.mode === 'binary' && (
          <div className="binary-pick">
            <button className="btn" onClick={async () => { const f = await pickFile(); if (f) set({ binaryPath: f.path }); }}>Select file</button>
            <span className="muted">{body.binaryPath || 'No file selected'}</span>
          </div>
        )}
        {body.mode === 'graphql' && (
          <div className="graphql">
            <div className="gql-pane">
              <div className="pane-label">QUERY</div>
              <CodeEditor value={body.graphql?.query} onChange={(v) => set({ graphql: { ...body.graphql, query: v } })} language="javascript" placeholder="query { ... }" />
            </div>
            <div className="gql-pane">
              <div className="pane-label">GRAPHQL VARIABLES (JSON)</div>
              <CodeEditor value={body.graphql?.variables} onChange={(v) => set({ graphql: { ...body.graphql, variables: v } })} language="json" placeholder="{ }" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
