// Postman Collection v2.0/v2.1 + environment import/export.
import { newRequest, newFolder, newCollection, newEnvironment, kv, uid } from './model.js';
import { splitUrl, parseQuery, pathVarNames } from './vars.js';

const scriptText = (events, listen) => {
  const e = (events || []).find((x) => x.listen === listen);
  if (!e?.script) return '';
  const ex = e.script.exec;
  return Array.isArray(ex) ? ex.join('\n') : ex || '';
};
const desc = (d) => (typeof d === 'string' ? d : d?.content || '');
const kvList = (arr) => (arr || []).map((x) => kv(x.key ?? '', x.value == null ? '' : String(x.value), { enabled: !x.disabled, description: desc(x.description) }));

function authParams(a, type) {
  const p = a[type];
  if (!p) return {};
  if (Array.isArray(p)) return Object.fromEntries(p.map((x) => [x.key, x.value]));
  return p; // v2.0 object form
}

function importAuth(a) {
  if (!a) return null;
  const p = authParams(a, a.type);
  switch (a.type) {
    case 'noauth': return { type: 'none' };
    case 'bearer': return { type: 'bearer', token: p.token || '' };
    case 'basic': return { type: 'basic', username: p.username || '', password: p.password || '' };
    case 'apikey': return { type: 'apikey', key: p.key || '', value: p.value || '', in: p.in === 'query' ? 'query' : 'header' };
    case 'oauth2': return { type: 'oauth2', accessToken: p.accessToken || '', headerPrefix: p.headerPrefix || 'Bearer' };
    default: return { type: 'none', _unsupported: a.type };
  }
}

function importRequest(item) {
  const r = item.request || {};
  const req = newRequest({ name: item.name || 'Request', description: desc(r.description) });
  if (typeof r === 'string') { req.url = r; return req; }
  req.method = (r.method || 'GET').toUpperCase();
  const url = typeof r.url === 'string' ? r.url : r.url?.raw || '';
  req.url = url;
  const { query } = splitUrl(url);
  if (r.url && typeof r.url === 'object' && Array.isArray(r.url.query)) req.params = kvList(r.url.query);
  else req.params = parseQuery(query).map((p) => kv(p.key, p.value));
  // disabled query params are not part of raw — make sure the raw URL only has enabled ones (Postman keeps that invariant)
  const pv = r.url && typeof r.url === 'object' ? r.url.variable || [] : [];
  req.pathVars = pathVarNames(url).map((n) => kv(n, pv.find((v) => v.key === n)?.value ?? ''));
  req.headers = kvList(r.header);
  const a = importAuth(r.auth);
  req.auth = a || { type: 'inherit' };
  const b = r.body;
  if (b && !b.disabled) {
    switch (b.mode) {
      case 'raw': {
        req.body.mode = 'raw';
        req.body.raw = b.raw || '';
        const lang = b.options?.raw?.language;
        const ct = req.headers.find((h) => h.key.toLowerCase() === 'content-type')?.value || '';
        req.body.rawLanguage = lang || (/json/.test(ct) ? 'json' : /xml/.test(ct) ? 'xml' : 'text');
        break;
      }
      case 'urlencoded': req.body.mode = 'urlencoded'; req.body.urlencoded = kvList(b.urlencoded); break;
      case 'formdata':
        req.body.mode = 'formdata';
        req.body.formdata = (b.formdata || []).map((f) => kv(f.key, f.value ?? '', { type: f.type === 'file' ? 'file' : 'text', src: Array.isArray(f.src) ? f.src[0] : f.src || '', enabled: !f.disabled }));
        break;
      case 'file': req.body.mode = 'binary'; req.body.binaryPath = b.file?.src || ''; break;
      case 'graphql': req.kind = 'graphql'; req.body.mode = 'graphql'; req.body.graphql = { query: b.graphql?.query || '', variables: b.graphql?.variables || '' }; break;
      default: break;
    }
  }
  req.preRequestScript = scriptText(item.event, 'prerequest');
  req.testScript = scriptText(item.event, 'test');
  return req;
}

function importItems(items) {
  return (items || []).map((it) => {
    if (Array.isArray(it.item)) {
      return newFolder({
        name: it.name || 'Folder', description: desc(it.description), items: importItems(it.item),
        auth: importAuth(it.auth) || { type: 'inherit' },
        preRequestScript: scriptText(it.event, 'prerequest'), testScript: scriptText(it.event, 'test'),
      });
    }
    return importRequest(it);
  });
}

export function detectAndImport(json) {
  if (json?.getman && Array.isArray(json.collections)) return { kind: 'backup', data: json };
  if (json?.info && Array.isArray(json.item)) return { kind: 'collection', data: importCollection(json) };
  if (json?.collection?.info) return { kind: 'collection', data: importCollection(json.collection) };
  if (Array.isArray(json?.values) && (json._postman_variable_scope === 'globals')) return { kind: 'globals', data: kvList(json.values.map((v) => ({ ...v, disabled: v.enabled === false }))) };
  if (Array.isArray(json?.values) && json.name !== undefined) return { kind: 'environment', data: importEnvironment(json) };
  if (json?.environment?.values) return { kind: 'environment', data: importEnvironment(json.environment) };
  throw new Error('Unrecognised file. Supported: Postman collection (v2.0/v2.1), Postman environment/globals, Getman backup.');
}

export function importCollection(pc) {
  return newCollection({
    name: pc.info?.name || 'Imported Collection',
    description: desc(pc.info?.description),
    items: importItems(pc.item),
    variables: kvList(pc.variable),
    auth: importAuth(pc.auth) || { type: 'none' },
    preRequestScript: scriptText(pc.event, 'prerequest'),
    testScript: scriptText(pc.event, 'test'),
  });
}

export function importEnvironment(pe) {
  return newEnvironment({ name: pe.name || 'Imported Environment', values: (pe.values || []).map((v) => kv(v.key, v.value == null ? '' : String(v.value), { enabled: v.enabled !== false, secret: v.type === 'secret' })) });
}

// ---------- export ----------
const exportKV = (l) => (l || []).map((x) => ({ key: x.key, value: x.value, ...(x.enabled === false ? { disabled: true } : {}), ...(x.description ? { description: x.description } : {}) }));
const exportEvents = (n) => {
  const ev = [];
  if (n.preRequestScript) ev.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: n.preRequestScript.split('\n') } });
  if (n.testScript) ev.push({ listen: 'test', script: { type: 'text/javascript', exec: n.testScript.split('\n') } });
  return ev.length ? ev : undefined;
};
function exportAuth(a) {
  if (!a || a.type === 'inherit') return undefined;
  const arr = (o) => Object.entries(o).map(([key, value]) => ({ key, value, type: 'string' }));
  switch (a.type) {
    case 'none': return { type: 'noauth' };
    case 'bearer': return { type: 'bearer', bearer: arr({ token: a.token || '' }) };
    case 'basic': return { type: 'basic', basic: arr({ username: a.username || '', password: a.password || '' }) };
    case 'apikey': return { type: 'apikey', apikey: arr({ key: a.key || '', value: a.value || '', in: a.in || 'header' }) };
    case 'oauth2': return { type: 'oauth2', oauth2: arr({ accessToken: a.accessToken || '', headerPrefix: a.headerPrefix || 'Bearer', addTokenTo: 'header' }) };
    default: return undefined;
  }
}
function exportUrl(r) {
  const { base, query } = splitUrl(r.url || '');
  const m = base.match(/^(?:([a-z]+):\/\/)?([^/]*)(.*)$/i) || [];
  const out = { raw: r.url || '' };
  if (m[1]) out.protocol = m[1];
  if (m[2]) out.host = m[2].split('.');
  const path = (m[3] || '').split('/').filter(Boolean);
  if (path.length) out.path = path;
  if ((r.params || []).length || query) out.query = exportKV(r.params);
  if ((r.pathVars || []).length) out.variable = r.pathVars.map((p) => ({ key: p.key, value: p.value }));
  return out;
}
function exportBody(b, kind) {
  switch (b?.mode) {
    case 'raw': return { mode: 'raw', raw: b.raw || '', options: { raw: { language: b.rawLanguage || 'text' } } };
    case 'urlencoded': return { mode: 'urlencoded', urlencoded: exportKV(b.urlencoded) };
    case 'formdata': return { mode: 'formdata', formdata: (b.formdata || []).map((f) => ({ key: f.key, ...(f.type === 'file' ? { type: 'file', src: f.src } : { type: 'text', value: f.value }), ...(f.enabled === false ? { disabled: true } : {}) })) };
    case 'binary': return { mode: 'file', file: { src: b.binaryPath } };
    case 'graphql': return { mode: 'graphql', graphql: { query: b.graphql?.query || '', variables: b.graphql?.variables || '' } };
    default: return kind === 'graphql' ? { mode: 'graphql', graphql: { query: '', variables: '' } } : undefined;
  }
}
function exportItems(items) {
  return (items || []).filter((it) => it.kind !== 'ws').map((it) => {
    if (it.type === 'folder') return { name: it.name, description: it.description || undefined, item: exportItems(it.items), auth: exportAuth(it.auth), event: exportEvents(it) };
    return {
      name: it.name,
      event: exportEvents(it),
      request: { method: it.method, header: exportKV(it.headers), body: exportBody(it.body, it.kind), url: exportUrl(it), auth: exportAuth(it.auth), description: it.description || undefined },
      response: [],
    };
  });
}
export function exportCollection(c) {
  return {
    info: { _postman_id: c.id, name: c.name, description: c.description || '', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: exportItems(c.items),
    auth: exportAuth(c.auth),
    event: exportEvents(c),
    variable: (c.variables || []).map((v) => ({ key: v.key, value: v.value, type: 'string', ...(v.enabled === false ? { disabled: true } : {}) })),
  };
}
export function exportEnvironment(e) {
  return {
    id: e.id || uid(), name: e.name,
    values: (e.values || []).map((v) => ({ key: v.key, value: v.value, type: v.secret ? 'secret' : 'default', enabled: v.enabled !== false })),
    _postman_variable_scope: 'environment', _postman_exported_using: 'Getman/1.0',
  };
}
export function exportGlobals(g) {
  return { name: 'Globals', values: (g || []).map((v) => ({ key: v.key, value: v.value, type: 'default', enabled: v.enabled !== false })), _postman_variable_scope: 'globals' };
}
