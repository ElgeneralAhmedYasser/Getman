import React from 'react';
import { useStore, updateEnvironment, setGlobals, setActiveEnv, updateNodeProps, toast } from '../store.js';
import KeyValueEditor from './KeyValueEditor.jsx';
import AuthEditor from './AuthEditor.jsx';
import ScriptEditor from './ScriptEditor.jsx';
import { findNode } from '../lib/model.js';
import { exportGlobals } from '../lib/postman.js';
import { useState } from 'react';

export function EnvironmentTab({ tab }) {
  const s = useStore();
  const env = s.environments.find((e) => e.id === tab.key);
  if (!env) return <div className="empty-hint">This environment was deleted.</div>;
  const active = s.activeEnvId === env.id;
  return (
    <div className="page">
      <div className="page-head">
        <input className="title-input" value={env.name} onChange={(e) => updateEnvironment(env.id, { name: e.target.value })} />
        <div className="spacer" />
        <button className={`btn ${active ? '' : 'primary'}`} onClick={() => setActiveEnv(active ? null : env.id)}>{active ? '✓ Active — click to deactivate' : 'Set as active environment'}</button>
      </div>
      <p className="hint pad">Use variables as <code>{'{{key}}'}</code> in URLs, headers, bodies and auth. Changes save automatically. 🔒 hides a value on screen.</p>
      <div className="scroll"><KeyValueEditor rows={env.values} onChange={(values) => updateEnvironment(env.id, { values })} secretColumn descColumn={false} keyPlaceholder="Variable" valuePlaceholder="Value" /></div>
    </div>
  );
}

export function GlobalsTab() {
  const s = useStore();
  const exp = async () => {
    const p = await window.getman.saveText({ defaultPath: 'globals.postman_globals.json', content: JSON.stringify(exportGlobals(s.globals), null, 2) });
    if (p) toast('Exported to ' + p, 'success');
  };
  return (
    <div className="page">
      <div className="page-head"><h2>Globals</h2><div className="spacer" /><button className="btn" onClick={exp}>Export</button></div>
      <p className="hint pad">Global variables are available in every request, with the lowest priority (local → data → environment → collection → global).</p>
      <div className="scroll"><KeyValueEditor rows={s.globals} onChange={setGlobals} secretColumn descColumn={false} keyPlaceholder="Variable" /></div>
    </div>
  );
}

export function CollectionTab({ tab }) {
  const s = useStore();
  const [sub, setSub] = useState('overview');
  const f = findNode(s.collections, tab.key);
  if (!f) return <div className="empty-hint">This item was deleted.</div>;
  const node = f.node;
  const isColl = node.type === 'collection';
  const set = (patch) => updateNodeProps(node.id, patch);
  const subs = [['overview', 'Overview'], ['auth', 'Authorization'], ['pre', 'Pre-request Script'], ['tests', 'Tests'], ...(isColl ? [['vars', 'Variables']] : [])];
  return (
    <div className="page">
      <div className="page-head">
        <span className="f-ic big">{isColl ? '🗂' : '📁'}</span>
        <input className="title-input" value={node.name} onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="subtabs">
        {subs.map(([k, l]) => <button key={k} className={`subtab ${sub === k ? 'active' : ''}`} onClick={() => setSub(k)}>{l}</button>)}
      </div>
      <div className="sub-content">
        {sub === 'overview' && (
          <div className="docs-pane">
            <textarea value={node.description || ''} placeholder="Describe this collection/folder…" onChange={(e) => set({ description: e.target.value })} />
          </div>
        )}
        {sub === 'auth' && <div className="scroll"><p className="hint pad">Requests inside that use “Inherit auth from parent” will use this.</p><AuthEditor auth={node.auth} onChange={(auth) => set({ auth })} allowInherit={!isColl} /></div>}
        {sub === 'pre' && <><p className="hint pad">Runs before every request inside this {isColl ? 'collection' : 'folder'}.</p><ScriptEditor kind="pre" value={node.preRequestScript} onChange={(v) => set({ preRequestScript: v })} /></>}
        {sub === 'tests' && <><p className="hint pad">Runs after every request inside this {isColl ? 'collection' : 'folder'}.</p><ScriptEditor kind="test" value={node.testScript} onChange={(v) => set({ testScript: v })} /></>}
        {sub === 'vars' && <div className="scroll"><p className="hint pad">Collection variables are shared by all requests in this collection.</p><KeyValueEditor rows={node.variables} onChange={(variables) => set({ variables })} descColumn={false} /></div>}
      </div>
    </div>
  );
}
