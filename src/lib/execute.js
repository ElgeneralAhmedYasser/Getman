// Full request pipeline shared by request tabs and the collection runner:
// pre-request scripts -> variable resolution -> auth -> send -> test scripts.
import { resolve, applyPathVars, encodeUrl, toMap } from './vars.js';
import { clone, uid } from './model.js';

const api = () => window.getman;

export function effectiveAuth(request, chain) {
  if (request.auth && request.auth.type !== 'inherit') return { auth: request.auth, from: 'request' };
  for (let i = chain.length - 1; i >= 0; i--) {
    const a = chain[i].auth;
    if (a && a.type !== 'inherit') return { auth: a, from: chain[i].name };
  }
  return { auth: { type: 'none' }, from: '' };
}

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** Resolve variables and auth into the concrete request that will hit the network. */
export function buildFinalRequest(request, chain, scopes) {
  const R = (s) => resolve(s, scopes);
  const headers = (request.headers || []).filter((h) => h.enabled !== false && h.key).map((h) => ({ key: R(h.key), value: R(h.value) }));
  const pathVars = (request.pathVars || []).map((p) => ({ ...p, value: R(p.value) }));
  let url = R(applyPathVars(request.url || '', pathVars));

  const { auth } = effectiveAuth(request, chain);
  const hasHeader = (k) => headers.some((h) => h.key.toLowerCase() === k.toLowerCase());
  const addQuery = (k, v) => { url += (url.includes('?') ? '&' : '?') + `${encodeURIComponent(k)}=${encodeURIComponent(v)}`; };
  switch (auth.type) {
    case 'bearer': if (!hasHeader('authorization')) headers.push({ key: 'Authorization', value: `Bearer ${R(auth.token || '')}` }); break;
    case 'basic': if (!hasHeader('authorization')) headers.push({ key: 'Authorization', value: `Basic ${b64(`${R(auth.username || '')}:${R(auth.password || '')}`)}` }); break;
    case 'apikey': {
      const k = R(auth.key || ''); const v = R(auth.value || '');
      if (k) { if (auth.in === 'query') addQuery(k, v); else if (!hasHeader(k)) headers.push({ key: k, value: v }); }
      break;
    }
    case 'oauth2': if (!hasHeader('authorization') && auth.accessToken) headers.push({ key: 'Authorization', value: `${auth.headerPrefix || 'Bearer'} ${R(auth.accessToken)}`.trim() }); break;
    default: break;
  }

  const b = clone(request.body || { mode: 'none' });
  if (request.kind === 'graphql' && b.mode === 'none') b.mode = 'graphql';
  b.raw = R(b.raw);
  b.urlencoded = (b.urlencoded || []).map((r) => ({ ...r, key: R(r.key), value: R(r.value) }));
  b.formdata = (b.formdata || []).map((r) => ({ ...r, key: R(r.key), value: r.type === 'file' ? r.value : R(r.value) }));
  if (b.graphql) b.graphql = { query: R(b.graphql.query), variables: R(b.graphql.variables) };
  b.binaryPath = R(b.binaryPath);

  url = url.trim();
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  return { method: request.method, url: encodeUrl(url), headers, body: b };
}

export function mergedSettings(global, request) {
  const s = { ...global };
  const r = request.settings || {};
  for (const k of ['followRedirects', 'verifySSL', 'timeout']) if (r[k] !== null && r[k] !== undefined && r[k] !== '') s[k] = r[k];
  return s;
}

/**
 * opts: { request, chain:[collection, ...folders], scopes:{environment, collection, globals, data, local},
 *         settings, info:{requestName, iteration, iterationCount}, sendId }
 * returns { response, tests, console, scopes, nextRequest, skipped, finalRequest, error }
 */
export async function executeRequest(opts) {
  const { chain = [], settings = {}, info = {} } = opts;
  let req = clone(opts.request);
  let scopes = { environment: {}, collection: {}, globals: {}, data: {}, local: {}, ...clone(opts.scopes || {}) };
  const tests = [];
  const consoleOut = [];
  let nextRequest;
  const sendSettings = mergedSettings(settings, req);

  const run = async (event, code, source, response) => {
    if (!code || !code.trim()) return null;
    const res = await api().runScript({
      event, code, response, settings: sendSettings,
      request: { method: req.method, url: req.url, headers: req.headers, body: req.body },
      variables: scopes,
      info: { ...info, requestId: req.id, requestName: req.name },
    });
    scopes = { ...scopes, environment: res.variables.environment, collection: res.variables.collection, globals: res.variables.globals, local: res.variables.local };
    for (const c of res.console) consoleOut.push({ ...c, source, event });
    for (const t of res.tests) tests.push({ ...t, source });
    if (res.nextRequest !== undefined) nextRequest = res.nextRequest;
    if (event === 'prerequest' && res.request) {
      req.method = res.request.method || req.method;
      req.url = res.request.url ?? req.url;
      req.headers = (res.request.headers || []).map((h) => ({ id: uid(), ...h }));
      req.body = res.request.body || req.body;
    }
    return res;
  };

  const levels = [...chain, req];
  for (const lvl of levels) {
    const r = await run('prerequest', lvl === req ? req.preRequestScript : lvl.preRequestScript, lvl === req ? 'request' : lvl.name);
    if (r?.skipRequest) return { skipped: true, tests, console: consoleOut, scopes, nextRequest };
  }

  let finalRequest;
  try {
    finalRequest = buildFinalRequest(req, chain, scopes);
  } catch (e) {
    return { error: e.message, tests, console: consoleOut, scopes, nextRequest };
  }

  const response = await api().send({ id: opts.sendId || uid(), ...finalRequest, settings: sendSettings });
  if (!response.ok) {
    consoleOut.push({ level: 'error', args: [`${finalRequest.method} ${finalRequest.url} — ${response.error}`], source: 'network' });
    return { response, error: response.error, tests, console: consoleOut, scopes, nextRequest, finalRequest };
  }
  consoleOut.unshift({ level: 'net', args: [`${finalRequest.method} ${finalRequest.url} → ${response.status} ${response.statusText} (${response.time} ms)`], source: 'network' });

  for (const lvl of levels) await run('test', lvl === req ? req.testScript : lvl.testScript, lvl === req ? 'request' : lvl.name, response);

  return { response, tests, console: consoleOut, scopes, nextRequest, finalRequest };
}

/** Apply a variables map back onto a kv list (update/add/remove keys that changed). */
export function mergeKV(list, before, after) {
  let out = (list || []).map((r) => ({ ...r }));
  for (const [k, v] of Object.entries(after || {})) {
    if (before && before[k] === v) continue;
    const row = out.find((r) => r.key === k && r.enabled !== false);
    if (row) row.value = v;
    else out.push({ id: uid(), key: k, value: v, enabled: true });
  }
  for (const k of Object.keys(before || {})) if (!(k in (after || {}))) out = out.filter((r) => !(r.key === k && r.enabled !== false));
  return out;
}

export { toMap };
