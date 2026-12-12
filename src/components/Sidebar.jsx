import React, { useState, useEffect } from 'react';
import {
  useStore, setState, openRequest, addCollection, addFolder, addRequestTo, renameNode, duplicateNode, deleteNode,
  moveNode, toggleExpanded, openSpecialTab, addEnvironment, deleteEnvironment, duplicateEnvironment, setActiveEnv,
  newTab, toast, openModal, confirmBox,
} from '../store.js';
import { methodColor, clone, uid } from '../lib/model.js';
import { exportCollection, exportEnvironment } from '../lib/postman.js';

export default function Sidebar() {
  const s = useStore();
  const [q, setQ] = useState('');
  const tabs = [['collections', 'Collections', '🗂'], ['environments', 'Environments', '🌐'], ['history', 'History', '🕘']];
  return (
    <aside className="sidebar">
      <nav className="side-rail">
        {tabs.map(([k, l, ic]) => (
          <button key={k} className={`rail-btn ${s.sidebarTab === k ? 'active' : ''}`} onClick={() => setState({ sidebarTab: k })} title={l}>
            <span className="rail-ic">{ic}</span><span className="rail-lbl">{l}</span>
          </button>
        ))}
      </nav>
      <div className="side-panel">
        <div className="side-head">
          <input className="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          {s.sidebarTab === 'collections' && <button className="icon-btn" title="New collection" onClick={addCollection}>＋</button>}
          {s.sidebarTab === 'environments' && <button className="icon-btn" title="New environment" onClick={addEnvironment}>＋</button>}
          {s.sidebarTab === 'history' && <button className="icon-btn" title="Clear history" onClick={async () => { if (await confirmBox('Clear history?', 'All history entries will be removed.', 'Clear')) setState({ history: [] }); }}>🗑</button>}
        </div>
        <div className="side-body">
          {s.sidebarTab === 'collections' && <CollectionTree q={q} />}
          {s.sidebarTab === 'environments' && <EnvList q={q} />}
          {s.sidebarTab === 'history' && <HistoryList q={q} />}
        </div>
      </div>
    </aside>
  );
}

// ---------- context menu ----------
function useMenu() {
  const [menu, setMenu] = useState(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('click', close); window.removeEventListener('blur', close); };
  }, [menu]);
  const open = (e, items) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - items.length * 30 - 10), items }); };
  const el = menu && (
    <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
      {menu.items.map((it, i) => it === '-' ? <div key={i} className="ctx-sep" /> : (
        <button key={i} className={`ctx-item ${it.danger ? 'danger' : ''}`} onClick={() => { setMenu(null); it.fn(); }}>{it.label}</button>
      ))}
    </div>
  );
  return [open, el];
}

async function exportColl(c) {
  const p = await window.getman.saveText({ defaultPath: `${c.name}.postman_collection.json`, content: JSON.stringify(exportCollection(c), null, 2), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (p) toast('Exported to ' + p, 'success');
}

// ---------- collections ----------
function matches(node, q) {
  if (!q) return true;
  if (node.name.toLowerCase().includes(q) || (node.url || '').toLowerCase().includes(q)) return true;
  return (node.items || []).some((c) => matches(c, q));
}

function CollectionTree({ q }) {
  const s = useStore();
  const [openMenu, menuEl] = useMenu();
  const [drop, setDrop] = useState(null); // {id, pos}
  const query = q.trim().toLowerCase();
  const activeItemId = s.tabs.find((t) => t.id === s.activeTabId)?.ref?.itemId;

  if (!s.collections.length) {
    return (
      <div className="side-empty">
        <p>Create a collection to group and save your requests.</p>
        <button className="btn primary" onClick={addCollection}>Create Collection</button>
        <button className="btn" onClick={() => openModal('import')}>Import</button>
      </div>
    );
  }

  const menuFor = (node, isRoot) => {
    if (node.type === 'request') return [
      { label: 'Open', fn: () => openRequest(node.id) },
      { label: 'Rename', fn: () => renameNode(node.id) },
      { label: 'Duplicate', fn: () => duplicateNode(node.id) },
      '-',
      { label: 'Delete', danger: true, fn: () => deleteNode(node.id) },
    ];
    return [
      { label: 'Add Request', fn: () => addRequestTo(node.id, 'http') },
      { label: 'Add GraphQL Request', fn: () => addRequestTo(node.id, 'graphql') },
      { label: 'Add WebSocket', fn: () => addRequestTo(node.id, 'ws') },
      { label: 'Add Folder', fn: () => addFolder(node.id) },
      '-',
      { label: `Run ${isRoot ? 'collection' : 'folder'}`, fn: () => openSpecialTab('runner', 'runner', 'Runner', { runTarget: node.id }) },
      { label: 'Edit (auth, scripts, variables)', fn: () => openSpecialTab('collection', node.id, node.name) },
      { label: 'Rename', fn: () => renameNode(node.id) },
      { label: 'Duplicate', fn: () => duplicateNode(node.id) },
      ...(isRoot ? [{ label: 'Export (Postman v2.1)', fn: () => exportColl(node) }] : []),
      '-',
      { label: 'Delete', danger: true, fn: () => deleteNode(node.id) },
    ];
  };

  const onDragOver = (e, node) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    const pos = node.items && y > 0.25 && y < 0.75 ? 'inside' : y < 0.5 ? 'before' : 'after';
    if (drop?.id !== node.id || drop?.pos !== pos) setDrop({ id: node.id, pos });
  };
  const onDrop = (e, node) => {
    e.preventDefault(); e.stopPropagation();
    const dragId = e.dataTransfer.getData('text/getman-node');
    if (dragId && drop) moveNode(dragId, node.id, drop.pos);
    setDrop(null);
  };

  const render = (node, depth, isRoot = false) => {
    if (!matches(node, query)) return null;
    const isOpen = query ? true : !!s.expanded[node.id];
    const isReq = node.type === 'request';
    const dropCls = drop?.id === node.id ? `drop-${drop.pos}` : '';
    return (
      <div key={node.id}>
        <div
          className={`tree-row ${isRoot ? 'root' : ''} ${activeItemId === node.id ? 'active' : ''} ${dropCls}`}
          style={{ paddingLeft: 6 + depth * 14 }}
          draggable
          onDragStart={(e) => { e.dataTransfer.setData('text/getman-node', node.id); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => onDragOver(e, node)}
          onDragLeave={() => setDrop(null)}
          onDrop={(e) => onDrop(e, node)}
          onClick={() => (isReq ? openRequest(node.id) : toggleExpanded(node.id))}
          onDoubleClick={() => !isReq && openSpecialTab('collection', node.id, node.name)}
          onContextMenu={(e) => openMenu(e, menuFor(node, isRoot))}
        >
          {!isReq && <span className="caret">{isOpen ? '▾' : '▸'}</span>}
          {isReq ? (
            node.kind === 'ws' ? <span className="m-tag" style={{ color: '#39c5cf' }}>WS</span>
              : <span className="m-tag" style={{ color: methodColor(node.method) }}>{node.kind === 'graphql' ? 'GQL' : node.method === 'DELETE' ? 'DEL' : node.method === 'OPTIONS' ? 'OPT' : node.method}</span>
          ) : <span className="f-ic">{isRoot ? '🗂' : '📁'}</span>}
          <span className="tree-name">{node.name}</span>
          <button className="row-more" onClick={(e) => openMenu(e, menuFor(node, isRoot))}>⋯</button>
        </div>
        {!isReq && isOpen && (
          <div>
            {(node.items || []).map((c) => render(c, depth + 1))}
            {!node.items?.length && !query && (
              <div className="tree-empty" style={{ paddingLeft: 22 + depth * 14 }}>
                Empty — <a onClick={() => addRequestTo(node.id)}>add a request</a>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="tree">
      {s.collections.map((c) => render(c, 0, true))}
      {menuEl}
    </div>
  );
}

// ---------- environments ----------
function EnvList({ q }) {
  const s = useStore();
  const [openMenu, menuEl] = useMenu();
  const query = q.trim().toLowerCase();
  const list = s.environments.filter((e) => !query || e.name.toLowerCase().includes(query));
  const exportEnv = async (e) => {
    const p = await window.getman.saveText({ defaultPath: `${e.name}.postman_environment.json`, content: JSON.stringify(exportEnvironment(e), null, 2) });
    if (p) toast('Exported to ' + p, 'success');
  };
  return (
    <div className="tree">
      <div className="tree-row" onClick={() => openSpecialTab('globals', 'globals', 'Globals')}>
        <span className="f-ic">🌍</span><span className="tree-name">Globals</span>
      </div>
      <div className="side-sep" />
      {list.map((e) => (
        <div key={e.id} className={`tree-row ${s.activeEnvId === e.id ? 'env-active' : ''}`}
          onClick={() => openSpecialTab('env', e.id, e.name)}
          onContextMenu={(ev) => openMenu(ev, [
            { label: 'Set as active', fn: () => setActiveEnv(e.id) },
            { label: 'Duplicate', fn: () => duplicateEnvironment(e.id) },
            { label: 'Export', fn: () => exportEnv(e) },
            '-',
            { label: 'Delete', danger: true, fn: () => deleteEnvironment(e.id) },
          ])}>
          <button className={`env-check ${s.activeEnvId === e.id ? 'on' : ''}`} title={s.activeEnvId === e.id ? 'Active environment' : 'Set active'} onClick={(ev) => { ev.stopPropagation(); setActiveEnv(s.activeEnvId === e.id ? null : e.id); }}>✓</button>
          <span className="tree-name">{e.name}</span>
          <span className="muted small">{e.values.length}</span>
          <button className="row-more" onClick={(ev) => openMenu(ev, [
            { label: 'Duplicate', fn: () => duplicateEnvironment(e.id) },
            { label: 'Export', fn: () => exportEnv(e) },
            '-',
            { label: 'Delete', danger: true, fn: () => deleteEnvironment(e.id) },
          ])}>⋯</button>
        </div>
      ))}
      {!s.environments.length && (
        <div className="side-empty">
          <p>Environments hold variables like {'{{baseUrl}}'} and {'{{token}}'} that change between dev, staging and production.</p>
          <button className="btn primary" onClick={addEnvironment}>Create Environment</button>
        </div>
      )}
      {menuEl}
    </div>
  );
}

// ---------- history ----------
function HistoryList({ q }) {
  const s = useStore();
  const query = q.trim().toLowerCase();
  const list = s.history.filter((h) => !query || (h.url || '').toLowerCase().includes(query) || (h.name || '').toLowerCase().includes(query));
  const groups = {};
  for (const h of list) {
    const d = new Date(h.time);
    const today = new Date(); const y = new Date(Date.now() - 864e5);
    const label = d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString();
    (groups[label] ||= []).push(h);
  }
  if (!list.length) return <div className="side-empty"><p>Requests you send will appear here.</p></div>;
  return (
    <div className="tree">
      {Object.entries(groups).map(([label, items]) => (
        <div key={label}>
          <div className="hist-group">{label}</div>
          {items.map((h) => (
            <div key={h.id} className="tree-row hist" title={`${h.method} ${h.url}\n${new Date(h.time).toLocaleString()}`}
              onClick={() => newTab(h.request.kind || 'http', { ...clone(h.request), id: uid() })}>
              <span className="m-tag" style={{ color: methodColor(h.method) }}>{h.method === 'DELETE' ? 'DEL' : h.method}</span>
              <span className="tree-name">{h.url || '(no url)'}</span>
              <span className={`h-status ${h.status && h.status < 400 ? 'ok' : 'bad'}`}>{h.status || 'ERR'}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
