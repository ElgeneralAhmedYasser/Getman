import React, { useState, useEffect } from 'react';
import { useStore, closeModal, saveTabAs, importParsed, toast, setState, backupData, buildScopes, chainFor, newTab } from '../store.js';
import { detectAndImport } from '../lib/postman.js';
import { isCurl, parseCurl } from '../lib/curl.js';
import { CODEGEN_LANGS, generateCode } from '../lib/codegen.js';
import { buildFinalRequest } from '../lib/execute.js';
import CodeEditor from './CodeEditor.jsx';

export default function ModalHost() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  const C = { prompt: PromptModal, confirm: ConfirmModal, saveAs: SaveAsModal, import: ImportModal, codegen: CodegenModal, cookies: CookiesModal, settings: SettingsModal }[modal.name];
  return C ? <C {...modal.props} /> : null;
}

function Modal({ title, children, footer, onClose = closeModal, wide }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head"><b>{title}</b><button className="icon-btn" onClick={onClose}>✕</button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

function PromptModal({ title, defaultValue, label, resolve }) {
  const [v, setV] = useState(defaultValue || '');
  const done = (val) => { closeModal(); resolve(val); };
  return (
    <Modal title={title} onClose={() => done(null)} footer={<><button className="btn" onClick={() => done(null)}>Cancel</button><button className="btn primary" onClick={() => done(v.trim() || null)}>OK</button></>}>
      <label className="field-label">{label}</label>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Enter' && done(v.trim() || null)} />
    </Modal>
  );
}

function ConfirmModal({ title, message, okLabel, resolve }) {
  const done = (val) => { closeModal(); resolve(val); };
  return (
    <Modal title={title} onClose={() => done(false)} footer={<><button className="btn" onClick={() => done(false)}>Cancel</button><button className="btn danger" autoFocus onClick={() => done(true)}>{okLabel}</button></>}>
      <p>{message}</p>
    </Modal>
  );
}

function SaveAsModal({ tabId }) {
  const s = useStore();
  const tab = s.tabs.find((t) => t.id === tabId);
  const [name, setName] = useState(tab?.draft?.name && !/^Untitled/.test(tab.draft.name) ? tab.draft.name : tab?.draft?.url?.replace(/^https?:\/\//, '').slice(0, 60) || 'New Request');
  const [target, setTarget] = useState(s.collections[0]?.id || '');
  const [newColl, setNewColl] = useState('');
  const options = [];
  const walk = (n, d) => { if (n.type === 'request') return; options.push({ id: n.id, label: `${'  '.repeat(d * 2)}${d ? '📁' : '🗂'} ${n.name}` }); (n.items || []).forEach((c) => walk(c, d + 1)); };
  s.collections.forEach((c) => walk(c, 0));
  const save = () => {
    if (!name.trim()) return;
    let parent = target;
    if (!parent || newColl.trim()) {
      const c = { id: crypto.randomUUID(), type: 'collection', name: newColl.trim() || 'My Collection', description: '', items: [], auth: { type: 'none' }, preRequestScript: '', testScript: '', variables: [] };
      setState((st) => ({ collections: [...st.collections, c] }));
      parent = c.id;
    }
    saveTabAs(tabId, parent, name.trim());
    closeModal();
  };
  return (
    <Modal title="Save request" footer={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <label className="field-label">Request name</label>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <label className="field-label">Save to</label>
      {options.length > 0 && (
        <div className="save-tree">
          {options.map((o) => <div key={o.id} className={`save-opt ${target === o.id && !newColl ? 'on' : ''}`} onClick={() => { setTarget(o.id); setNewColl(''); }}>{o.label}</div>)}
        </div>
      )}
      <label className="field-label">{options.length ? '…or create a new collection' : 'New collection name'}</label>
      <input value={newColl} placeholder="Collection name" onChange={(e) => setNewColl(e.target.value)} />
    </Modal>
  );
}

function ImportModal() {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const handleText = (t, name = 'pasted text') => {
    setErr('');
    const trimmed = t.trim();
    if (!trimmed) return;
    try {
      if (isCurl(trimmed)) {
        const req = parseCurl(trimmed);
        newTab('http', req);
        toast('cURL imported into a new tab', 'success');
        closeModal();
        return;
      }
      const json = JSON.parse(trimmed);
      const { kind, data } = detectAndImport(json);
      importParsed(kind, data);
      closeModal();
    } catch (e) {
      setErr(`${name}: ${e.message}`);
    }
  };
  const pick = async () => {
    const files = await window.getman.openText({ multi: true, filters: [{ name: 'Postman / Getman JSON', extensions: ['json'] }, { name: 'All files', extensions: ['*'] }] });
    if (!files) return;
    for (const f of files) {
      try { const { kind, data } = detectAndImport(JSON.parse(f.content)); importParsed(kind, data); } catch (e) { setErr(`${f.name}: ${e.message}`); return; }
    }
    closeModal();
  };
  return (
    <Modal title="Import" wide footer={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn primary" onClick={() => handleText(text)} disabled={!text.trim()}>Import text</button></>}>
      <div className="import-drop" onDragOver={(e) => e.preventDefault()} onDrop={async (e) => {
        e.preventDefault();
        for (const f of e.dataTransfer.files) handleText(await f.text(), f.name);
      }}>
        <p>Drop Postman collection / environment / Getman backup files here</p>
        <button className="btn primary" onClick={pick}>Choose files…</button>
      </div>
      <label className="field-label">Or paste cURL or raw JSON</label>
      <textarea className="import-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={"curl -X POST https://api.example.com/users -H 'Content-Type: application/json' -d '{\"name\":\"Ahmed\"}'"} />
      {err && <div className="form-error">{err}</div>}
    </Modal>
  );
}

function CodegenModal({ tabId }) {
  const s = useStore();
  const tab = s.tabs.find((t) => t.id === tabId);
  const [lang, setLang] = useState(localStorage.getItem('getman.codegen') || 'cURL');
  const [resolveVars, setResolveVars] = useState(true);
  if (!tab) return null;
  const chain = chainFor(tab.ref?.itemId);
  const scopes = resolveVars ? buildScopes(chain) : {};
  let code;
  try { code = generateCode(lang, buildFinalRequest(tab.draft, chain, scopes)); } catch (e) { code = '// ' + e.message; }
  return (
    <Modal title="Code snippet" wide footer={<><button className="btn" onClick={() => { navigator.clipboard.writeText(code); toast('Copied'); }}>Copy</button><button className="btn primary" onClick={closeModal}>Done</button></>}>
      <div className="codegen">
        <div className="codegen-langs">
          {CODEGEN_LANGS.map((l) => <div key={l} className={`save-opt ${lang === l ? 'on' : ''}`} onClick={() => { setLang(l); try { localStorage.setItem('getman.codegen', l); } catch { /* ignore */ } }}>{l}</div>)}
          <label className="check"><input type="checkbox" checked={resolveVars} onChange={(e) => setResolveVars(e.target.checked)} /> Resolve variables</label>
        </div>
        <div className="codegen-code"><CodeEditor value={code} readOnly language={lang.startsWith('JavaScript') || lang.startsWith('Node') ? 'javascript' : 'text'} /></div>
      </div>
    </Modal>
  );
}

function CookiesModal() {
  const [list, setList] = useState([]);
  const [url, setUrl] = useState('');
  const [cookie, setCookie] = useState('');
  const refresh = () => window.getman.cookies.list().then(setList);
  useEffect(() => { refresh(); }, []);
  const domains = [...new Set(list.map((c) => c.domain))];
  const add = async () => {
    try { await window.getman.cookies.add({ url, cookie }); setCookie(''); refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal title="Cookies" wide footer={<><button className="btn danger" onClick={async () => { await window.getman.cookies.clear(); refresh(); }}>Clear all</button><button className="btn primary" onClick={closeModal}>Close</button></>}>
      <p className="hint">Cookies set by responses are stored here and sent automatically on later requests to the same domain (turn this off in Settings).</p>
      <div className="row-gap">
        <input placeholder="https://api.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
        <input placeholder="name=value; Path=/" value={cookie} onChange={(e) => setCookie(e.target.value)} />
        <button className="btn" onClick={add} disabled={!url || !cookie}>Add</button>
      </div>
      <div className="cookie-list">
        {!list.length && <div className="empty-hint">No cookies yet</div>}
        {domains.map((d) => (
          <div key={d} className="cookie-domain">
            <div className="cookie-dhead"><b>{d}</b><button className="link-btn" onClick={async () => { await window.getman.cookies.clear(d); refresh(); }}>Clear domain</button></div>
            {list.filter((c) => c.domain === d).map((c) => (
              <div key={c.key + c.path} className="cookie-row">
                <span className="mono"><b>{c.key}</b>={c.value}</span>
                <span className="muted small">{c.path} · {c.expires}{c.httpOnly ? ' · HttpOnly' : ''}{c.secure ? ' · Secure' : ''}</span>
                <button className="icon-btn" onClick={async () => { await window.getman.cookies.remove(c); refresh(); }}>✕</button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function SettingsModal() {
  const s = useStore();
  const [info, setInfo] = useState(null);
  useEffect(() => { window.getman.appInfo().then(setInfo); }, []);
  const set = (patch) => setState((st) => ({ settings: { ...st.settings, ...patch } }));
  const st = s.settings;
  const backup = async () => {
    const p = await window.getman.saveText({ defaultPath: `getman-backup-${new Date().toISOString().slice(0, 10)}.json`, content: JSON.stringify(backupData(), null, 2) });
    if (p) toast('Backup saved to ' + p, 'success');
  };
  return (
    <Modal title="Settings" wide footer={<button className="btn primary" onClick={closeModal}>Done</button>}>
      <div className="settings-list">
        <Setting title="Theme"><select value={st.theme} onChange={(e) => set({ theme: e.target.value })}><option value="dark">Dark</option><option value="light">Light</option></select></Setting>
        <Setting title="Font size" hint="Editor and table text size in px"><input type="number" min="10" max="20" value={st.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) || 13 })} /></Setting>
        <Setting title="Request timeout (ms)" hint="0 = never time out"><input type="number" min="0" value={st.timeout} onChange={(e) => set({ timeout: Number(e.target.value) || 0 })} /></Setting>
        <Setting title="SSL certificate verification" hint="Turn off for local servers with self-signed certificates"><Toggle v={st.verifySSL} on={(v) => set({ verifySSL: v })} /></Setting>
        <Setting title="Automatically follow redirects"><Toggle v={st.followRedirects} on={(v) => set({ followRedirects: v })} /></Setting>
        <Setting title="Send cookies automatically" hint="Use the cookie jar for every request"><Toggle v={st.sendCookies} on={(v) => set({ sendCookies: v })} /></Setting>
        <Setting title="Proxy" hint="e.g. http://127.0.0.1:8888 (leave empty for none)"><input value={st.proxy} placeholder="http://host:port" onChange={(e) => set({ proxy: e.target.value.trim() })} /></Setting>
        <Setting title="History limit" hint="Number of sent requests kept"><input type="number" min="10" value={st.historyLimit} onChange={(e) => set({ historyLimit: Number(e.target.value) || 300 })} /></Setting>
        <Setting title="Data" hint={info ? `Stored in ${info.dataFile}` : ''}>
          <button className="btn" onClick={backup}>Export full backup</button>
        </Setting>
        <div className="muted small">Getman {info?.version} · {info?.platform}</div>
      </div>
    </Modal>
  );
}

const Setting = ({ title, hint, children }) => (
  <div className="setting"><div><b>{title}</b>{hint && <p className="hint">{hint}</p>}</div><div>{children}</div></div>
);
const Toggle = ({ v, on }) => <button className={`toggle ${v ? 'on' : ''}`} onClick={() => on(!v)}><span /></button>;

