// Global app state (tiny external store) + all actions.
import { useSyncExternalStore } from 'react';
import {
  uid, clone, reId, newRequest, newFolder, newCollection, newEnvironment,
  findNode, updateNode, removeNode, insertNode, isAncestor,
} from './lib/model.js';
import { executeRequest, mergeKV } from './lib/execute.js';
import { toMap } from './lib/vars.js';

export const DEFAULT_SETTINGS = {
  timeout: 0, verifySSL: true, followRedirects: true, proxy: '', sendCookies: true,
  historyLimit: 300, theme: 'dark', fontSize: 13,
};

let state = {
  loaded: false,
  collections: [],
  environments: [],
  globals: [],
  activeEnvId: null,
  history: [],
  settings: { ...DEFAULT_SETTINGS },
  tabs: [],
  activeTabId: null,
  sidebarTab: 'collections',
  expanded: {},
  modal: null,
  toasts: [],
};
const listeners = new Set();

export const getState = () => state;
export function setState(patch) {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
export const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const useStore = (sel = (s) => s) => useSyncExternalStore(subscribe, () => sel(state));

// ---------- persistence ----------
const PERSIST_KEYS = ['collections', 'environments', 'globals', 'activeEnvId', 'history', 'settings', 'tabs', 'activeTabId', 'sidebarTab', 'expanded'];
let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const data = { version: 1 };
    for (const k of PERSIST_KEYS) data[k] = state[k];
    data.tabs = state.tabs.map((t) => ({ ...t, response: undefined, result: undefined, loading: false, wsLog: undefined, wsStatus: undefined, runResult: undefined, running: false }));
    window.getman.save(data).catch((e) => console.error('save failed', e));
  }, 400);
}

export async function loadState() {
  const data = (await window.getman.load()) || null;
  if (data) {
    const patch = {};
    for (const k of PERSIST_KEYS) if (data[k] !== undefined) patch[k] = data[k];
    patch.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
    setState({ ...patch, loaded: true });
  } else {
    seedWelcome();
  }
  if (!state.tabs.length) newTab('http');
  window.getman.ws.onEvent((evt) => {
    const t = state.tabs.find((x) => x.id === evt.id);
    if (!t) return;
    const entry = { dir: evt.type === 'message' ? 'in' : 'sys', type: evt.type, data: evt.data, time: evt.time };
    const wsStatus = evt.type === 'open' ? 'connected' : evt.type === 'close' ? 'disconnected' : evt.type === 'error' && t.wsStatus === 'connecting' ? 'disconnected' : t.wsStatus;
    updateTab(evt.id, { wsLog: [...(t.wsLog || []), entry].slice(-2000), wsStatus });
  });
  let prev = state;
  subscribe(() => {
    if (PERSIST_KEYS.some((k) => state[k] !== prev[k])) persist();
    prev = state;
  });
}

function seedWelcome() {
  const env = newEnvironment({ name: 'Local', values: [{ id: uid(), key: 'baseUrl', value: 'https://httpbin.org', enabled: true }] });
  const get = newRequest({ name: 'Get with query', url: '{{baseUrl}}/get?hello=world', params: [{ id: uid(), key: 'hello', value: 'world', enabled: true }],
    testScript: "pm.test('Status is 200', () => pm.response.to.have.status(200));\npm.test('Echoes query', () => {\n  pm.expect(pm.response.json().args.hello).to.eql('world');\n});" });
  const post = newRequest({ name: 'Post JSON', method: 'POST', url: '{{baseUrl}}/post',
    body: { ...newRequest().body, mode: 'raw', rawLanguage: 'json', raw: '{\n  "id": "{{$guid}}",\n  "name": "Getman",\n  "time": "{{$isoTimestamp}}"\n}' },
    testScript: "pm.test('Status is 200', () => pm.response.to.be.ok);\nconst body = pm.response.json();\npm.environment.set('lastName', body.json.name);" });
  const coll = newCollection({ name: 'Getman Samples', description: 'Sample requests against httpbin.org', items: [get, post] });
  setState({ loaded: true, collections: [coll], environments: [env], activeEnvId: env.id, expanded: { [coll.id]: true } });
}

// ---------- UI helpers ----------
export function toast(message, kind = 'info') {
  const id = uid();
  setState((s) => ({ toasts: [...s.toasts, { id, message, kind }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3500);
}
export const openModal = (name, props = {}) => setState({ modal: { name, props } });
export const closeModal = () => setState({ modal: null });
export function prompt(title, defaultValue = '', label = 'Name') {
  return new Promise((resolve) => openModal('prompt', { title, defaultValue, label, resolve }));
}
export function confirmBox(title, message, okLabel = 'Delete') {
  return new Promise((resolve) => openModal('confirm', { title, message, okLabel, resolve }));
}

// ---------- tabs ----------
const activeTab = () => state.tabs.find((t) => t.id === state.activeTabId);

export function newTab(kind = 'http', draft) {
  const req = draft || newRequest({ name: kind === 'ws' ? 'WebSocket' : kind === 'graphql' ? 'GraphQL Request' : 'Untitled Request', kind });
  if (kind === 'graphql' && !draft) { req.method = 'POST'; req.body.mode = 'graphql'; }
  const tab = { id: uid(), type: 'request', ref: null, draft: req, dirty: false };
  setState((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
  return tab.id;
}

export function openRequest(itemId) {
  const existing = state.tabs.find((t) => t.type === 'request' && t.ref?.itemId === itemId);
  if (existing) return setState({ activeTabId: existing.id });
  const f = findNode(state.collections, itemId);
  if (!f) return;
  // Replace the active tab if it's a pristine untitled one (like Postman's preview tab).
  const cur = activeTab();
  const tab = { id: uid(), type: 'request', ref: { itemId }, draft: clone(f.node), dirty: false };
  if (cur && cur.type === 'request' && !cur.ref && !cur.dirty && !cur.response && !cur.draft.url) {
    setState((s) => ({ tabs: s.tabs.map((t) => (t.id === cur.id ? tab : t)), activeTabId: tab.id }));
  } else setState((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
}

export function openSpecialTab(type, key, title, extra = {}) {
  const existing = state.tabs.find((t) => t.type === type && t.key === key);
  if (existing) return setState({ activeTabId: existing.id });
  const tab = { id: uid(), type, key, title, ...extra };
  setState((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
}

export async function closeTab(id) {
  const t = state.tabs.find((x) => x.id === id);
  if (!t) return;
  if (t.dirty) {
    const ok = await confirmBox('Unsaved changes', `"${t.draft?.name || t.title}" has unsaved changes. Close without saving?`, 'Close without saving');
    if (!ok) return;
  }
  if (t.draft?.kind === 'ws') window.getman.ws.close({ id: t.id });
  setState((s) => {
    const idx = s.tabs.findIndex((x) => x.id === id);
    const tabs = s.tabs.filter((x) => x.id !== id);
    let activeTabId = s.activeTabId;
    if (activeTabId === id) activeTabId = tabs[Math.min(idx, tabs.length - 1)]?.id || null;
    return { tabs, activeTabId };
  });
}

export const updateTab = (id, patch) =>
  setState((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...(typeof patch === 'function' ? patch(t) : patch) } : t)) }));

export function updateDraft(tabId, fn) {
  updateTab(tabId, (t) => ({ draft: fn(clone(t.draft)), dirty: true }));
}

export function saveTab(tabId = state.activeTabId) {
  const t = state.tabs.find((x) => x.id === tabId);
  if (!t || t.type !== 'request') return;
  if (t.ref && findNode(state.collections, t.ref.itemId)) {
    setState((s) => ({ collections: updateNode(s.collections, t.ref.itemId, () => clone({ ...t.draft, id: t.ref.itemId })) }));
    updateTab(tabId, { dirty: false });
    toast('Saved');
  } else {
    openModal('saveAs', { tabId });
  }
}

export function saveTabAs(tabId, parentId, name) {
  const t = state.tabs.find((x) => x.id === tabId);
  const node = reId({ ...t.draft, name });
  setState((s) => ({ collections: insertNode(s.collections, parentId, node), expanded: { ...s.expanded, [parentId]: true } }));
  updateTab(tabId, { ref: { itemId: node.id }, draft: clone(node), dirty: false });
  toast(`Saved "${name}"`);
}

// ---------- sending ----------
export function buildScopes(chain) {
  const env = state.environments.find((e) => e.id === state.activeEnvId);
  return { environment: toMap(env?.values), collection: toMap(chain[0]?.variables), globals: toMap(state.globals), local: {}, data: {} };
}

/** Writes changed variable scopes back into environment / collection / globals. */
export function writeBackScopes(before, after, collectionId) {
  setState((s) => {
    const patch = {};
    if (s.activeEnvId) patch.environments = s.environments.map((e) => (e.id === s.activeEnvId ? { ...e, values: mergeKV(e.values, before.environment, after.environment) } : e));
    else if (Object.keys(after.environment || {}).length) {
      // No environment selected: Postman drops these; we keep them in globals to avoid surprising data loss.
      patch.globals = mergeKV(s.globals, {}, after.environment);
    }
    patch.globals = mergeKV(patch.globals || s.globals, before.globals, after.globals);
    if (collectionId) patch.collections = updateNode(s.collections, collectionId, (c) => ({ ...c, variables: mergeKV(c.variables, before.collection, after.collection) }));
    return patch;
  });
}

export function chainFor(itemId) {
  if (!itemId) return [];
  const f = findNode(state.collections, itemId);
  return f ? f.path : [];
}

export async function sendTab(tabId = state.activeTabId) {
  const t = state.tabs.find((x) => x.id === tabId);
  if (!t || t.type !== 'request' || t.loading) return;
  const chain = chainFor(t.ref?.itemId);
  const scopes = buildScopes(chain);
  const sendId = uid();
  updateTab(tabId, { loading: true, sendId, result: null });
  const started = Date.now();
  let res;
  try {
    res = await executeRequest({ request: t.draft, chain, scopes, settings: state.settings, sendId, info: { iteration: 0, iterationCount: 1 } });
  } catch (e) {
    res = { error: e.message, tests: [], console: [{ level: 'error', args: [e.message] }], scopes };
  }
  writeBackScopes(scopes, res.scopes || scopes, chain[0]?.id);
  addHistory(t.draft, res, started);
  updateTab(tabId, { loading: false, response: res.response || null, result: { tests: res.tests, console: res.console, error: res.error, skipped: res.skipped, finalRequest: res.finalRequest } });
}

export function cancelTab(tabId = state.activeTabId) {
  const t = state.tabs.find((x) => x.id === tabId);
  if (t?.sendId) window.getman.cancel(t.sendId);
}

function addHistory(draft, res, started) {
  const entry = {
    id: uid(), time: started, method: draft.method, url: res.finalRequest?.url || draft.url, name: draft.name,
    status: res.response?.ok ? res.response.status : null, ms: res.response?.time ?? null, error: res.error || null,
    request: clone({ ...draft, id: uid() }),
  };
  setState((s) => ({ history: [entry, ...s.history].slice(0, s.settings.historyLimit || 300) }));
}

// ---------- collections ----------
export async function addCollection() {
  const name = await prompt('New collection', 'New Collection');
  if (!name) return;
  const c = newCollection({ name });
  setState((s) => ({ collections: [...s.collections, c], expanded: { ...s.expanded, [c.id]: true }, sidebarTab: 'collections' }));
  return c.id;
}
export async function addFolder(parentId) {
  const name = await prompt('New folder', 'New Folder');
  if (!name) return;
  setState((s) => ({ collections: insertNode(s.collections, parentId, newFolder({ name })), expanded: { ...s.expanded, [parentId]: true } }));
}
export function addRequestTo(parentId, kind = 'http') {
  const r = newRequest({ name: kind === 'ws' ? 'New WebSocket' : 'New Request', kind });
  if (kind === 'graphql') { r.method = 'POST'; r.body.mode = 'graphql'; }
  setState((s) => ({ collections: insertNode(s.collections, parentId, r), expanded: { ...s.expanded, [parentId]: true } }));
  openRequest(r.id);
}
export async function renameNode(id) {
  const f = findNode(state.collections, id);
  if (!f) return;
  const name = await prompt('Rename', f.node.name);
  if (!name) return;
  setState((s) => ({
    collections: updateNode(s.collections, id, (n) => ({ ...n, name })),
    tabs: s.tabs.map((t) => (t.ref?.itemId === id ? { ...t, draft: { ...t.draft, name } } : t.key === id ? { ...t, title: name } : t)),
  }));
}
export function duplicateNode(id) {
  const f = findNode(state.collections, id);
  if (!f) return;
  const copy = reId({ ...f.node, name: f.node.name + ' Copy' });
  if (!f.parent) setState((s) => ({ collections: [...s.collections, copy] }));
  else {
    const idx = f.parent.items.findIndex((x) => x.id === id);
    setState((s) => ({ collections: insertNode(s.collections, f.parent.id, copy, idx + 1) }));
  }
}
export async function deleteNode(id) {
  const f = findNode(state.collections, id);
  if (!f) return;
  const ok = await confirmBox(`Delete "${f.node.name}"?`, f.node.items ? 'Everything inside it will be deleted too. This cannot be undone.' : 'This cannot be undone.');
  if (!ok) return;
  setState((s) => ({
    collections: removeNode(s.collections, id),
    tabs: s.tabs.map((t) => (t.ref && !findNode(removeNode(s.collections, id), t.ref.itemId) ? { ...t, ref: null, dirty: true } : t)).filter((t) => !(t.key === id && t.type === 'collection')),
  }));
}
export function updateNodeProps(id, patch) {
  setState((s) => ({ collections: updateNode(s.collections, id, (n) => ({ ...n, ...patch })) }));
}
/** Drag & drop: position 'inside' | 'before' | 'after' */
export function moveNode(dragId, targetId, position) {
  if (dragId === targetId || isAncestor(state.collections, dragId, targetId)) return;
  const drag = findNode(state.collections, dragId);
  const target = findNode(state.collections, targetId);
  if (!drag || !target) return;
  if (drag.node.type === 'collection') {
    if (target.node.type !== 'collection') return;
    const cols = state.collections.filter((c) => c.id !== dragId);
    const idx = cols.findIndex((c) => c.id === targetId) + (position === 'after' ? 1 : 0);
    cols.splice(idx, 0, drag.node);
    return setState({ collections: cols });
  }
  let cols = removeNode(state.collections, dragId);
  if (position === 'inside' && target.node.items) cols = insertNode(cols, targetId, drag.node);
  else {
    const t2 = findNode(cols, targetId);
    if (!t2?.parent) return;
    const idx = t2.parent.items.findIndex((x) => x.id === targetId) + (position === 'after' ? 1 : 0);
    cols = insertNode(cols, t2.parent.id, drag.node, idx);
  }
  setState({ collections: cols });
}
export const toggleExpanded = (id, v) => setState((s) => ({ expanded: { ...s.expanded, [id]: v ?? !s.expanded[id] } }));

// ---------- environments ----------
export async function addEnvironment() {
  const name = await prompt('New environment', 'New Environment');
  if (!name) return;
  const e = newEnvironment({ name });
  setState((s) => ({ environments: [...s.environments, e], sidebarTab: 'environments' }));
  openSpecialTab('env', e.id, e.name);
}
export const updateEnvironment = (id, patch) => setState((s) => ({ environments: s.environments.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
export async function deleteEnvironment(id) {
  const e = state.environments.find((x) => x.id === id);
  if (!(await confirmBox(`Delete environment "${e?.name}"?`, 'This cannot be undone.'))) return;
  setState((s) => ({ environments: s.environments.filter((x) => x.id !== id), activeEnvId: s.activeEnvId === id ? null : s.activeEnvId, tabs: s.tabs.filter((t) => !(t.type === 'env' && t.key === id)) }));
}
export function duplicateEnvironment(id) {
  const e = state.environments.find((x) => x.id === id);
  const copy = reId({ ...e, name: e.name + ' Copy' });
  setState((s) => ({ environments: [...s.environments, copy] }));
}
export const setActiveEnv = (id) => setState({ activeEnvId: id || null });
export const setGlobals = (globals) => setState({ globals });

// ---------- import ----------
export function importParsed(kind, data) {
  if (kind === 'collection') { setState((s) => ({ collections: [...s.collections, data], expanded: { ...s.expanded, [data.id]: true }, sidebarTab: 'collections' })); toast(`Imported collection "${data.name}"`, 'success'); }
  if (kind === 'environment') { setState((s) => ({ environments: [...s.environments, data] })); toast(`Imported environment "${data.name}"`, 'success'); }
  if (kind === 'globals') { setState((s) => ({ globals: [...s.globals, ...data] })); toast('Imported globals', 'success'); }
  if (kind === 'backup') {
    setState((s) => ({
      collections: [...s.collections, ...data.collections.map(reId)],
      environments: [...s.environments, ...(data.environments || []).map(reId)],
      globals: [...s.globals, ...(data.globals || [])],
    }));
    toast('Backup imported', 'success');
  }
}
export function backupData() {
  return { getman: true, version: 1, exportedAt: new Date().toISOString(), collections: state.collections, environments: state.environments, globals: state.globals };
}
