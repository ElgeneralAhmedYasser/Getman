import React, { useState, useRef, useCallback } from 'react';
import { useStore, updateDraft, sendTab, cancelTab, saveTab, openModal, chainFor } from '../store.js';
import { METHODS, methodColor, uid } from '../lib/model.js';
import { splitUrl, parseQuery, buildUrl, pathVarNames, toMap } from '../lib/vars.js';
import { effectiveAuth } from '../lib/execute.js';
import { isCurl, parseCurl } from '../lib/curl.js';
import VarInput from './VarInput.jsx';
import KeyValueEditor from './KeyValueEditor.jsx';
import AuthEditor from './AuthEditor.jsx';
import BodyEditor from './BodyEditor.jsx';
import ScriptEditor from './ScriptEditor.jsx';
import ResponseViewer from './ResponseViewer.jsx';
import WebSocketPanel from './WebSocketPanel.jsx';

export default function RequestEditor({ tab }) {
  if (tab.draft.kind === 'ws') return <WebSocketPanel tab={tab} />;
  return <HttpEditor tab={tab} />;
}

function HttpEditor({ tab }) {
  const s = useStore();
  const d = tab.draft;
  const [sub, setSub] = useState(d.kind === 'graphql' ? 'body' : 'params');
  const [split, setSplit] = useState(48);
  const wrap = useRef(null);
  const chain = chainFor(tab.ref?.itemId);
  const chainVars = toMap(chain[0]?.variables);
  const up = (fn) => updateDraft(tab.id, fn);

  const onUrl = (url) => {
    if (isCurl(url)) {
      try {
        const r = parseCurl(url);
        up((x) => ({ ...x, method: r.method, url: r.url, params: r.params, pathVars: r.pathVars, headers: r.headers, body: r.body, auth: r.auth, settings: { ...x.settings, ...r.settings } }));
        return;
      } catch { /* fall through and treat as text */ }
    }
    up((x) => {
      const { query } = splitUrl(url);
      const parsed = parseQuery(query).map((p, i) => {
        const prev = x.params.filter((q) => q.enabled !== false)[i];
        return { id: prev?.id || uid(), key: p.key, value: p.value, enabled: true, description: prev?.description || '' };
      });
      const disabled = x.params.filter((p) => p.enabled === false);
      const names = pathVarNames(url);
      const pathVars = names.map((n) => x.pathVars?.find((p) => p.key === n) || { id: uid(), key: n, value: '', enabled: true, description: '' });
      return { ...x, url, params: [...parsed, ...disabled], pathVars };
    });
  };
  const onParams = (params) => up((x) => { const { base, hash } = splitUrl(x.url); return { ...x, params, url: buildUrl(base, params, hash) }; });

  const onKey = (e) => { if (e.key === 'Enter') sendTab(tab.id); };

  const startDrag = useCallback((e) => {
    e.preventDefault();
    const rect = wrap.current.getBoundingClientRect();
    const move = (ev) => setSplit(Math.min(85, Math.max(15, ((ev.clientY - rect.top) / rect.height) * 100)));
    const upFn = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', upFn); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', upFn);
  }, []);

  const count = (l) => (l || []).filter((x) => x.enabled !== false && x.key).length;
  const inherited = effectiveAuth({ auth: { type: 'inherit' } }, chain);
  const subs = [
    ['params', 'Params', count(d.params) + count(d.pathVars)],
    ['auth', 'Authorization', d.auth?.type && d.auth.type !== 'inherit' && d.auth.type !== 'none' ? '●' : 0],
    ['headers', 'Headers', count(d.headers)],
    ['body', 'Body', d.body?.mode && d.body.mode !== 'none' ? '●' : 0],
    ['pre', 'Pre-request Script', d.preRequestScript?.trim() ? '●' : 0],
    ['tests', 'Tests', d.testScript?.trim() ? '●' : 0],
    ['settings', 'Settings', 0],
    ['docs', 'Docs', 0],
  ];

  return (
    <div className="request-editor" ref={wrap}>
      <div className="req-top" style={{ height: `${split}%` }}>
        <div className="breadcrumb">
          {chain.map((c) => <span key={c.id} className="crumb">{c.name} /</span>)}
          <span className="crumb-name">{d.name}{tab.dirty && <span className="dirty-dot" title="Unsaved changes">●</span>}</span>
          <div className="spacer" />
          <button className="btn ghost small" onClick={() => openModal('codegen', { tabId: tab.id })} title="Generate code snippet">{'</>'} Code</button>
          <button className="btn ghost small" onClick={() => saveTab(tab.id)} title="Save (Ctrl+S)">💾 Save</button>
        </div>
        <div className="url-bar">
          <select className="method-select" value={d.method} style={{ color: methodColor(d.method) }} onChange={(e) => up((x) => ({ ...x, method: e.target.value }))}>
            {METHODS.map((m) => <option key={m} value={m} style={{ color: methodColor(m) }}>{m}</option>)}
          </select>
          <VarInput className="url-input" value={d.url} onChange={onUrl} onKeyDown={onKey} chainVars={chainVars}
            placeholder={d.kind === 'graphql' ? 'Enter GraphQL endpoint URL' : 'Enter URL or paste a cURL command'} />
          {tab.loading
            ? <button className="btn danger send" onClick={() => cancelTab(tab.id)}>Cancel</button>
            : <button className="btn primary send" onClick={() => sendTab(tab.id)} title="Send (Ctrl+Enter)">Send</button>}
        </div>

        <div className="subtabs">
          {subs.map(([k, label, n]) => (
            <button key={k} className={`subtab ${sub === k ? 'active' : ''}`} onClick={() => setSub(k)}>
              {label}{n ? <span className="badge">{n}</span> : null}
            </button>
          ))}
        </div>

        <div className="sub-content">
          {sub === 'params' && (
            <div className="scroll">
              <div className="section-title">Query Params</div>
              <KeyValueEditor rows={d.params} onChange={onParams} />
              {d.pathVars?.length > 0 && (
                <>
                  <div className="section-title">Path Variables</div>
                  <KeyValueEditor rows={d.pathVars} onChange={(pathVars) => up((x) => ({ ...x, pathVars }))} readOnlyKeys allowAdd={false} />
                </>
              )}
              {!d.pathVars?.length && <p className="hint pad">Tip: write <code>/users/:id</code> in the URL to get a Path Variable.</p>}
            </div>
          )}
          {sub === 'auth' && <div className="scroll"><AuthEditor auth={d.auth} onChange={(auth) => up((x) => ({ ...x, auth }))} inheritedFrom={inherited.from || (chain.length ? 'none set' : 'no parent — save into a collection to inherit')} /></div>}
          {sub === 'headers' && (
            <div className="scroll">
              <KeyValueEditor rows={d.headers} onChange={(headers) => up((x) => ({ ...x, headers }))} />
              <p className="hint pad">Auto-generated when not set: User-Agent, Accept, Content-Type (from Body), Cookie (cookie jar), Authorization (from Auth).</p>
            </div>
          )}
          {sub === 'body' && <BodyEditor body={d.body} onChange={(body) => up((x) => ({ ...x, body }))} />}
          {sub === 'pre' && <ScriptEditor kind="pre" value={d.preRequestScript} onChange={(v) => up((x) => ({ ...x, preRequestScript: v }))} />}
          {sub === 'tests' && <ScriptEditor kind="test" value={d.testScript} onChange={(v) => up((x) => ({ ...x, testScript: v }))} />}
          {sub === 'settings' && <RequestSettings d={d} up={up} globalSettings={s.settings} />}
          {sub === 'docs' && (
            <div className="docs-pane">
              <textarea value={d.description || ''} placeholder="Describe this request (Markdown supported in exports)…" onChange={(e) => up((x) => ({ ...x, description: e.target.value }))} />
            </div>
          )}
        </div>
      </div>
      <div className="h-splitter" onMouseDown={startDrag} />
      <div className="req-bottom" style={{ height: `${100 - split}%` }}>
        <ResponseViewer tab={tab} />
      </div>
    </div>
  );
}

function TriState({ value, onChange, globalValue }) {
  return (
    <select value={value === null || value === undefined ? 'inherit' : value ? 'on' : 'off'} onChange={(e) => onChange(e.target.value === 'inherit' ? null : e.target.value === 'on')}>
      <option value="inherit">Use app setting ({globalValue ? 'ON' : 'OFF'})</option>
      <option value="on">ON</option>
      <option value="off">OFF</option>
    </select>
  );
}

function RequestSettings({ d, up, globalSettings }) {
  const set = (patch) => up((x) => ({ ...x, settings: { ...x.settings, ...patch } }));
  return (
    <div className="scroll settings-list">
      <div className="setting">
        <div><b>Automatically follow redirects</b><p className="hint">Follow HTTP 3xx responses as redirects.</p></div>
        <TriState value={d.settings?.followRedirects} onChange={(v) => set({ followRedirects: v })} globalValue={globalSettings.followRedirects} />
      </div>
      <div className="setting">
        <div><b>Enable SSL certificate verification</b><p className="hint">Turn off to test servers with self-signed certificates.</p></div>
        <TriState value={d.settings?.verifySSL} onChange={(v) => set({ verifySSL: v })} globalValue={globalSettings.verifySSL} />
      </div>
      <div className="setting">
        <div><b>Request timeout (ms)</b><p className="hint">Empty = app setting ({globalSettings.timeout || 'no timeout'}). 0 = no timeout.</p></div>
        <input type="number" min="0" value={d.settings?.timeout ?? ''} onChange={(e) => set({ timeout: e.target.value === '' ? null : Number(e.target.value) })} placeholder="app default" />
      </div>
    </div>
  );
}
