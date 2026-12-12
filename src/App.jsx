import React, { useEffect, useState } from 'react';
import {
  useStore, setState, newTab, closeTab, sendTab, saveTab, openModal, openSpecialTab, setActiveEnv,
  addCollection, addEnvironment, getState,
} from './store.js';
import { findNode, methodColor } from './lib/model.js';
import Sidebar from './components/Sidebar.jsx';
import RequestEditor from './components/RequestEditor.jsx';
import Runner from './components/Runner.jsx';
import { EnvironmentTab, GlobalsTab, CollectionTab } from './components/VariablesEditor.jsx';
import ModalHost from './components/Modals.jsx';

export default function App() {
  const s = useStore();
  const [newMenu, setNewMenu] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = s.settings.theme;
    document.documentElement.style.setProperty('--fs', `${s.settings.fontSize || 13}px`);
  }, [s.settings.theme, s.settings.fontSize]);

  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const st = getState();
      if (e.key === 'Enter') { e.preventDefault(); sendTab(); }
      else if (e.key.toLowerCase() === 's') { e.preventDefault(); saveTab(); }
      else if (e.key.toLowerCase() === 't') { e.preventDefault(); newTab('http'); }
      else if (e.key.toLowerCase() === 'w') { e.preventDefault(); if (st.activeTabId) closeTab(st.activeTabId); }
      else if (e.key.toLowerCase() === 'o') { e.preventDefault(); openModal('import'); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const i = st.tabs.findIndex((t) => t.id === st.activeTabId);
        const n = st.tabs.length; if (!n) return;
        setState({ activeTabId: st.tabs[(i + (e.shiftKey ? -1 : 1) + n) % n].id });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!newMenu) return;
    const c = () => setNewMenu(false);
    window.addEventListener('click', c);
    return () => window.removeEventListener('click', c);
  }, [newMenu]);

  const active = s.tabs.find((t) => t.id === s.activeTabId);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">G</span> Getman</div>
        <div className="new-wrap">
          <button className="btn primary small" onClick={(e) => { e.stopPropagation(); setNewMenu(!newMenu); }}>＋ New</button>
          {newMenu && (
            <div className="ctx-menu" style={{ top: 34, left: 0 }}>
              <button className="ctx-item" onClick={() => newTab('http')}>HTTP Request</button>
              <button className="ctx-item" onClick={() => newTab('graphql')}>GraphQL Request</button>
              <button className="ctx-item" onClick={() => newTab('ws')}>WebSocket</button>
              <div className="ctx-sep" />
              <button className="ctx-item" onClick={addCollection}>Collection</button>
              <button className="ctx-item" onClick={addEnvironment}>Environment</button>
            </div>
          )}
        </div>
        <button className="btn ghost small" onClick={() => openModal('import')}>⤒ Import</button>
        <button className="btn ghost small" onClick={() => openSpecialTab('runner', 'runner', 'Runner')}>▶ Runner</button>
        <button className="btn ghost small" onClick={() => openModal('cookies')}>🍪 Cookies</button>
        <div className="spacer" />
        <select className="env-select" value={s.activeEnvId || ''} onChange={(e) => setActiveEnv(e.target.value)} title="Active environment">
          <option value="">No Environment</option>
          {s.environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        {s.activeEnvId && <button className="icon-btn" title="Edit environment" onClick={() => { const e = s.environments.find((x) => x.id === s.activeEnvId); if (e) openSpecialTab('env', e.id, e.name); }}>👁</button>}
        <button className="icon-btn" title="Settings" onClick={() => openModal('settings')}>⚙</button>
      </header>

      <div className="main">
        <Sidebar />
        <section className="workspace">
          <TabBar />
          <div className="tab-content">
            {!active && (
              <div className="response empty">
                <div className="empty-art">G</div>
                <div className="muted">No open tabs</div>
                <button className="btn primary" onClick={() => newTab('http')}>New Request</button>
              </div>
            )}
            {active?.type === 'request' && <RequestEditor key={active.id} tab={active} />}
            {active?.type === 'env' && <EnvironmentTab tab={active} />}
            {active?.type === 'globals' && <GlobalsTab tab={active} />}
            {active?.type === 'collection' && <CollectionTab key={active.key} tab={active} />}
            {active?.type === 'runner' && <Runner tab={active} />}
          </div>
        </section>
      </div>

      <ModalHost />
      <div className="toasts">{s.toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}</div>
    </div>
  );
}

function TabBar() {
  const s = useStore();
  const title = (t) => {
    if (t.type === 'request') return t.draft.name;
    if (t.type === 'env') return s.environments.find((e) => e.id === t.key)?.name || t.title;
    if (t.type === 'collection') return findNode(s.collections, t.key)?.node.name || t.title;
    return t.title;
  };
  const icon = (t) => {
    if (t.type === 'request') {
      if (t.draft.kind === 'ws') return <span className="m-tag" style={{ color: '#39c5cf' }}>WS</span>;
      if (t.draft.kind === 'graphql') return <span className="m-tag" style={{ color: '#e535ab' }}>GQL</span>;
      return <span className="m-tag" style={{ color: methodColor(t.draft.method) }}>{t.draft.method === 'DELETE' ? 'DEL' : t.draft.method}</span>;
    }
    return <span className="m-tag">{{ env: '🌐', globals: '🌍', collection: '🗂', runner: '▶' }[t.type]}</span>;
  };
  return (
    <div className="tabbar">
      <div className="tabs-scroll">
        {s.tabs.map((t) => (
          <div key={t.id} className={`tab ${t.id === s.activeTabId ? 'active' : ''}`} onClick={() => setState({ activeTabId: t.id })}
            onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } }} title={t.draft?.url || title(t)}>
            {icon(t)}
            <span className="tab-title">{title(t)}</span>
            {t.loading && <span className="spinner tiny" />}
            {t.dirty ? <span className="tab-dirty" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>●</span>
              : <span className="tab-x" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>✕</span>}
          </div>
        ))}
      </div>
      <button className="icon-btn tab-add" title="New tab (Ctrl+T)" onClick={() => newTab('http')}>＋</button>
    </div>
  );
}
