// Data model factories and tree helpers.
export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export const kv = (key = '', value = '', extra = {}) => ({ id: uid(), key, value, enabled: true, description: '', ...extra });

export function newRequest(over = {}) {
  return {
    id: uid(),
    type: 'request',
    kind: 'http', // http | graphql | ws
    name: 'New Request',
    method: 'GET',
    url: '',
    params: [],
    pathVars: [],
    headers: [],
    body: {
      mode: 'none', // none | raw | urlencoded | formdata | binary | graphql
      raw: '',
      rawLanguage: 'json',
      urlencoded: [],
      formdata: [],
      binaryPath: '',
      graphql: { query: '', variables: '' },
    },
    auth: { type: 'inherit' },
    preRequestScript: '',
    testScript: '',
    settings: { followRedirects: null, verifySSL: null, timeout: null },
    description: '',
    ws: { protocols: '', message: '' },
    ...over,
  };
}

export const newFolder = (over = {}) => ({
  id: uid(), type: 'folder', name: 'New Folder', description: '', items: [],
  auth: { type: 'inherit' }, preRequestScript: '', testScript: '', ...over,
});

export const newCollection = (over = {}) => ({
  id: uid(), type: 'collection', name: 'New Collection', description: '', items: [],
  auth: { type: 'none' }, preRequestScript: '', testScript: '', variables: [], ...over,
});

export const newEnvironment = (over = {}) => ({ id: uid(), name: 'New Environment', values: [], ...over });

export const clone = (x) => JSON.parse(JSON.stringify(x));

/** Deep copy giving every node and kv-row a fresh id. */
export function reId(node) {
  const n = clone(node);
  const walk = (x) => {
    x.id = uid();
    for (const k of ['params', 'headers', 'pathVars', 'variables', 'values']) if (Array.isArray(x[k])) x[k].forEach((r) => (r.id = uid()));
    if (x.body) for (const k of ['urlencoded', 'formdata']) (x.body[k] || []).forEach((r) => (r.id = uid()));
    (x.items || []).forEach(walk);
  };
  walk(n);
  return n;
}

// ---- tree helpers (collections are trees of folders/requests) ----

/** Returns { node, parent, path:[collection, ...folders] } or null */
export function findNode(collections, id) {
  for (const c of collections) {
    if (c.id === id) return { node: c, parent: null, path: [] };
    const r = findIn(c, id, [c]);
    if (r) return r;
  }
  return null;
}
function findIn(parent, id, path) {
  for (const it of parent.items || []) {
    if (it.id === id) return { node: it, parent, path };
    if (it.items) {
      const r = findIn(it, id, [...path, it]);
      if (r) return r;
    }
  }
  return null;
}

export function collectionOf(collections, id) {
  const f = findNode(collections, id);
  if (!f) return null;
  return f.path.length ? f.path[0] : f.node;
}

/** Immutable update of a node anywhere in the collections tree. */
export function updateNode(collections, id, fn) {
  const rec = (n) => {
    if (n.id === id) return fn(n);
    if (!n.items) return n;
    let changed = false;
    const items = n.items.map((c) => { const r = rec(c); if (r !== c) changed = true; return r; });
    return changed ? { ...n, items } : n;
  };
  return collections.map(rec);
}

export function removeNode(collections, id) {
  const rec = (n) => {
    if (!n.items) return n;
    const items = n.items.filter((c) => c.id !== id).map(rec);
    return { ...n, items };
  };
  return collections.filter((c) => c.id !== id).map(rec);
}

/** Insert `node` into container `parentId` at index (default end). */
export function insertNode(collections, parentId, node, index = -1) {
  return updateNode(collections, parentId, (p) => {
    const items = [...(p.items || [])];
    if (index < 0 || index > items.length) items.push(node);
    else items.splice(index, 0, node);
    return { ...p, items };
  });
}

export function isAncestor(collections, ancestorId, id) {
  const f = findNode(collections, id);
  return !!f && f.path.some((p) => p.id === ancestorId);
}

/** Flatten requests in execution order */
export function flattenRequests(node) {
  const out = [];
  const walk = (n) => {
    for (const it of n.items || []) {
      if (it.type === 'request') out.push(it);
      else walk(it);
    }
  };
  if (node.type === 'request') return [node];
  walk(node);
  return out;
}

export const methodColor = (m) =>
  ({ GET: '#3fb950', POST: '#e3b341', PUT: '#58a6ff', PATCH: '#bc8cff', DELETE: '#f85149', HEAD: '#39c5cf', OPTIONS: '#db61a2' }[m] || '#8b949e');
