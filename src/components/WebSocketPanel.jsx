import React, { useEffect, useRef, useState } from 'react';
import { updateDraft, updateTab, saveTab, getState, buildScopes, chainFor } from '../store.js';
import { resolve } from '../lib/vars.js';
import VarInput from './VarInput.jsx';
import KeyValueEditor from './KeyValueEditor.jsx';
import CodeEditor from './CodeEditor.jsx';

export default function WebSocketPanel({ tab }) {
  const d = tab.draft;
  const [sub, setSub] = useState('message');
  const [filter, setFilter] = useState('');
  const [fmt, setFmt] = useState('text');
  const logRef = useRef(null);
  const status = tab.wsStatus || 'disconnected';
  const log = tab.wsLog || [];
  const up = (fn) => updateDraft(tab.id, fn);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [log.length]);

  const scopes = () => buildScopes(chainFor(tab.ref?.itemId));
  const connect = async () => {
    const sc = scopes();
    let url = resolve(d.url, sc).trim();
    if (url && !/^wss?:\/\//i.test(url)) url = 'ws://' + url.replace(/^https?:\/\//i, '');
    updateTab(tab.id, { wsStatus: 'connecting', wsLog: [...log, { dir: 'sys', type: 'info', data: `Connecting to ${url}…`, time: Date.now() }] });
    await window.getman.ws.connect({
      id: tab.id, url,
      headers: (d.headers || []).map((h) => ({ ...h, key: resolve(h.key, sc), value: resolve(h.value, sc) })),
      protocols: d.ws?.protocols || '', verifySSL: getState().settings.verifySSL,
    });
  };
  const disconnect = () => window.getman.ws.close({ id: tab.id });
  const send = async () => {
    const msg = resolve(d.ws?.message || '', scopes());
    const r = await window.getman.ws.send({ id: tab.id, data: msg });
    const t = getState().tabs.find((x) => x.id === tab.id);
    updateTab(tab.id, { wsLog: [...(t.wsLog || []), r.ok ? { dir: 'out', type: 'message', data: msg, time: Date.now() } : { dir: 'sys', type: 'error', data: r.error, time: Date.now() }] });
  };

  const shown = filter ? log.filter((l) => String(l.data).toLowerCase().includes(filter.toLowerCase())) : log;

  return (
    <div className="request-editor ws">
      <div className="req-top" style={{ height: '45%' }}>
        <div className="breadcrumb">
          <span className="ws-tag">WS</span>
          <span className="crumb-name">{d.name}{tab.dirty && <span className="dirty-dot">●</span>}</span>
          <div className="spacer" />
          <button className="btn ghost small" onClick={() => saveTab(tab.id)}>💾 Save</button>
        </div>
        <div className="url-bar">
          <span className={`ws-dot ${status}`} title={status} />
          <VarInput className="url-input" value={d.url} onChange={(url) => up((x) => ({ ...x, url }))} placeholder="ws://localhost:8080 or wss://echo.websocket.org" onKeyDown={(e) => e.key === 'Enter' && status === 'disconnected' && connect()} />
          {status === 'disconnected'
            ? <button className="btn primary send" onClick={connect}>Connect</button>
            : <button className="btn danger send" onClick={disconnect}>{status === 'connecting' ? 'Cancel' : 'Disconnect'}</button>}
        </div>
        <div className="subtabs">
          {[['message', 'Message'], ['headers', 'Headers'], ['settings', 'Settings']].map(([k, l]) => (
            <button key={k} className={`subtab ${sub === k ? 'active' : ''}`} onClick={() => setSub(k)}>{l}</button>
          ))}
        </div>
        <div className="sub-content">
          {sub === 'message' && (
            <div className="ws-compose">
              <CodeEditor value={d.ws?.message || ''} onChange={(v) => up((x) => ({ ...x, ws: { ...x.ws, message: v } }))} language={fmt} placeholder="Compose message" />
              <div className="ws-compose-bar">
                <select value={fmt} onChange={(e) => setFmt(e.target.value)}><option value="text">Text</option><option value="json">JSON</option></select>
                <div className="spacer" />
                <button className="btn primary" disabled={status !== 'connected'} onClick={send}>Send</button>
              </div>
            </div>
          )}
          {sub === 'headers' && <div className="scroll"><KeyValueEditor rows={d.headers} onChange={(headers) => up((x) => ({ ...x, headers }))} /></div>}
          {sub === 'settings' && (
            <div className="scroll settings-list">
              <div className="setting">
                <div><b>Sub-protocols</b><p className="hint">Comma-separated list sent in Sec-WebSocket-Protocol.</p></div>
                <input value={d.ws?.protocols || ''} onChange={(e) => up((x) => ({ ...x, ws: { ...x.ws, protocols: e.target.value } }))} placeholder="graphql-ws, mqtt" />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="req-bottom" style={{ height: '55%' }}>
        <div className="response">
          <div className="resp-bar">
            <b className="pad-l">Messages</b>
            <div className="spacer" />
            <input className="search small" placeholder="Search messages" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <button className="btn ghost small" onClick={() => updateTab(tab.id, { wsLog: [] })}>Clear</button>
          </div>
          <div className="scroll ws-log" ref={logRef}>
            {!shown.length && <div className="empty-hint">Connect to start exchanging messages</div>}
            {shown.map((m, i) => (
              <div key={i} className={`ws-msg ${m.dir} t-${m.type}`}>
                <span className="ws-arrow">{m.dir === 'in' ? '↓' : m.dir === 'out' ? '↑' : '•'}</span>
                <pre>{prettyMaybe(m.data)}</pre>
                <span className="ws-time">{new Date(m.time).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function prettyMaybe(s) {
  if (typeof s !== 'string' || !/^\s*[[{]/.test(s)) return s;
  try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; }
}
