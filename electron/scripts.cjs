// Script sandbox: implements a Postman-compatible `pm` API for pre-request and test scripts.
// Note: Node's `vm` isolates globals but is not a hard security boundary. Only run scripts you trust.
const vm = require('vm');
const crypto = require('crypto');
const chai = require('chai');
const http = require('./http.cjs');

const { expect } = chai;
const DYN_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

function dynamicValue(name) {
  const r = (n) => Math.floor(Math.random() * n);
  const words = ['alpha', 'bravo', 'delta', 'echo', 'nova', 'orbit', 'pixel', 'quartz', 'river', 'sierra'];
  switch (name) {
    case '$guid': case '$randomUUID': return crypto.randomUUID();
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$randomInt': return String(r(1001));
    case '$randomBoolean': return String(Math.random() < 0.5);
    case '$randomEmail': return `${words[r(10)]}.${r(10000)}@example.com`;
    case '$randomUserName': return `${words[r(10)]}${r(1000)}`;
    case '$randomFirstName': return ['Ahmed', 'Sara', 'Omar', 'Mona', 'Youssef', 'Laila'][r(6)];
    case '$randomLastName': return ['Hassan', 'Ali', 'Mostafa', 'Ibrahim', 'Saleh', 'Nour'][r(6)];
    case '$randomWord': return words[r(10)];
    case '$randomPhoneNumber': return `+20 1${r(3)}${String(r(1e8)).padStart(8, '0')}`;
    case '$randomAlphaNumeric': return 'abcdefghijklmnopqrstuvwxyz0123456789'[r(36)];
    case '$randomColor': return ['red', 'green', 'blue', 'orange', 'purple'][r(5)];
    case '$randomIP': return `${r(256)}.${r(256)}.${r(256)}.${r(256)}`;
    case '$randomPrice': return (Math.random() * 1000).toFixed(2);
    default: return undefined;
  }
}

class VarScope {
  constructor(obj) { this._v = { ...(obj || {}) }; }
  get(k) { return this._v[k]; }
  set(k, v) { this._v[k] = typeof v === 'string' ? v : v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); }
  unset(k) { delete this._v[k]; }
  has(k) { return Object.prototype.hasOwnProperty.call(this._v, k); }
  clear() { this._v = {}; }
  toObject() { return { ...this._v }; }
  replaceIn(s) { return String(s).replace(DYN_RE, (m, k) => (this.has(k) ? this._v[k] : dynamicValue(k) ?? m)); }
}

class HeaderList {
  constructor(list) { this._l = (list || []).map((h) => ({ key: h.key, value: h.value, enabled: h.enabled !== false })); }
  _f(k) { return this._l.find((h) => h.enabled && h.key.toLowerCase() === String(k).toLowerCase()); }
  get(k) { const h = this._f(k); return h ? h.value : undefined; }
  has(k, v) { const h = this._f(k); return !!h && (v === undefined || h.value === v); }
  add(h) { if (typeof h === 'string') { const i = h.indexOf(':'); h = { key: h.slice(0, i).trim(), value: h.slice(i + 1).trim() }; } this._l.push({ key: h.key, value: String(h.value), enabled: true }); }
  upsert(h) { const e = this._f(h.key); if (e) e.value = String(h.value); else this.add(h); }
  remove(k) { this._l = this._l.filter((h) => h.key.toLowerCase() !== String(k).toLowerCase()); }
  toObject() { const o = {}; for (const h of this._l) if (h.enabled) o[h.key.toLowerCase()] = h.value; return o; }
  all() { return this._l.filter((h) => h.enabled); }
  each(fn) { this.all().forEach(fn); }
  count() { return this.all().length; }
  toJSON() { return this._l; }
}

function makeResponse(r) {
  if (!r) return undefined;
  const headers = new HeaderList(r.headers);
  const text = () => r.bodyText || '';
  const json = () => JSON.parse(text());
  const res = {
    code: r.status, status: r.statusText, headers, responseTime: r.time, responseSize: r.size?.body ?? 0,
    text, json, reason: () => r.statusText,
    cookies: { get: (n) => (r.cookies || []).find((c) => c.key === n)?.value, has: (n) => (r.cookies || []).some((c) => c.key === n), toObject: () => Object.fromEntries((r.cookies || []).map((c) => [c.key, c.value])) },
  };
  const range = (lo, hi, label) => () => expect(r.status, `expected response to be ${label} but got ${r.status}`).to.be.within(lo, hi);
  const be = {};
  Object.defineProperties(be, {
    ok: { get: () => expect(r.status, `expected response code to be 200 but got ${r.status}`).to.equal(200) },
    success: { get: range(200, 299, '2xx') },
    info: { get: range(100, 199, '1xx') },
    redirection: { get: range(300, 399, '3xx') },
    clientError: { get: range(400, 499, '4xx') },
    serverError: { get: range(500, 599, '5xx') },
    error: { get: range(400, 599, '4xx or 5xx') },
    notFound: { get: () => expect(r.status).to.equal(404) },
    unauthorized: { get: () => expect(r.status).to.equal(401) },
    forbidden: { get: () => expect(r.status).to.equal(403) },
    badRequest: { get: () => expect(r.status).to.equal(400) },
    json: { get: () => { expect(() => json(), 'expected response body to be valid JSON').to.not.throw(); } },
  });
  const have = {
    status: (s) => (typeof s === 'number' ? expect(r.status, `expected response to have status code ${s} but got ${r.status}`).to.equal(s) : expect(r.statusText).to.equal(s)),
    header: (k, v) => { expect(headers.has(k), `expected response to have header ${k}`).to.equal(true); if (v !== undefined) expect(headers.get(k)).to.equal(v); },
    body: (b) => { if (b === undefined) expect(text().length).to.be.above(0); else if (b instanceof RegExp) expect(text()).to.match(b); else expect(text()).to.equal(b); },
    jsonBody: (p, v) => {
      const data = json();
      if (p === undefined) return;
      if (typeof p === 'object') return expect(data).to.deep.include(p);
      const val = String(p).split('.').reduce((o, k) => (o == null ? undefined : o[k]), data);
      if (v === undefined) expect(val, `expected JSON body to have path ${p}`).to.not.equal(undefined);
      else expect(val).to.deep.equal(v);
    },
    responseTime: { below: (ms) => expect(r.time).to.be.below(ms) },
  };
  res.to = { be, have };
  return res;
}

/**
 * payload: { code, event:'prerequest'|'test', request, response, variables:{environment, collection, globals, local, data},
 *            info:{requestName, iteration, iterationCount}, settings }
 */
async function runScript(payload) {
  const { code = '', event = 'test', info = {} } = payload;
  const v = payload.variables || {};
  const env = new VarScope(v.environment);
  const coll = new VarScope(v.collection);
  const glob = new VarScope(v.globals);
  const local = new VarScope(v.local);
  const data = new VarScope(v.data);
  const tests = [];
  const logs = [];
  const pending = new Set();
  let nextRequest; let skipRequest = false;

  const resolveVar = (k) => {
    for (const s of [local, data, env, coll, glob]) if (s.has(k)) return s.get(k);
    return undefined;
  };
  const replaceIn = (str) => String(str).replace(DYN_RE, (m, k) => { const val = resolveVar(k); return val !== undefined ? val : dynamicValue(k) ?? m; });

  const reqIn = payload.request || {};
  const reqHeaders = new HeaderList(reqIn.headers);
  const request = {
    method: reqIn.method, name: info.requestName,
    url: { raw: reqIn.url, toString() { return this.raw; }, update(u) { this.raw = String(u); } },
    headers: reqHeaders,
    body: reqIn.body ? JSON.parse(JSON.stringify(reqIn.body)) : { mode: 'none' },
    addHeader: (h) => reqHeaders.add(h), removeHeader: (k) => reqHeaders.remove(k), upsertHeader: (h) => reqHeaders.upsert(h),
  };

  const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)).catch(() => {}); return p; };

  const record = (name, err) => tests.push({ name: String(name), passed: !err, error: err ? (err.message || String(err)) : '' });
  const test = (name, fn) => {
    try {
      const out = typeof fn === 'function' ? fn() : undefined;
      if (out && typeof out.then === 'function') track(Promise.resolve(out).then(() => record(name), (e) => record(name, e)));
      else record(name);
    } catch (e) { record(name, e); }
  };
  test.skip = (name) => tests.push({ name: String(name), passed: true, skipped: true, error: '' });

  const sendRequest = (opts, cb) => {
    const r = typeof opts === 'string' ? { url: opts, method: 'GET' } : opts;
    const hdrs = Array.isArray(r.header) ? r.header : r.header && typeof r.header === 'object' ? Object.entries(r.header).map(([key, value]) => ({ key, value })) : [];
    let body = { mode: 'none' };
    if (r.body) {
      if (typeof r.body === 'string') body = { mode: 'raw', raw: r.body };
      else if (r.body.mode === 'raw') body = { mode: 'raw', raw: r.body.raw, rawLanguage: r.body.options?.raw?.language || 'text' };
      else if (r.body.mode === 'urlencoded') body = { mode: 'urlencoded', urlencoded: r.body.urlencoded };
      else if (r.body.mode === 'formdata') body = { mode: 'formdata', formdata: r.body.formdata };
      else if (r.body.mode === 'graphql') body = { mode: 'graphql', graphql: { query: r.body.graphql?.query, variables: JSON.stringify(r.body.graphql?.variables || {}) } };
    }
    const p = http.send({ id: 'sr-' + crypto.randomUUID(), method: r.method || 'GET', url: replaceIn(typeof r.url === 'string' ? r.url : r.url?.raw || ''), headers: hdrs.map((h) => ({ ...h, value: replaceIn(h.value) })), body, settings: payload.settings })
      .then((res) => {
        if (!res.ok) { const e = new Error(res.error); if (cb) cb(e, null); else throw e; return; }
        const wrapped = makeResponse(res);
        if (cb) cb(null, wrapped);
        return wrapped;
      });
    return track(cb ? p.catch((e) => logs.push({ level: 'error', args: ['pm.sendRequest callback error: ' + e.message] })) : p);
  };

  const fmt = (a) => { if (typeof a === 'string') return a; try { return JSON.stringify(a, null, 2); } catch { return String(a); } };
  const mkLog = (level) => (...args) => logs.push({ level, args: args.map(fmt) });
  const sandboxConsole = { log: mkLog('log'), info: mkLog('info'), warn: mkLog('warn'), error: mkLog('error'), debug: mkLog('debug') };

  const response = makeResponse(payload.response);
  const pm = {
    environment: env, collectionVariables: coll, globals: glob, iterationData: data,
    variables: { get: resolveVar, set: (k, val) => local.set(k, val), has: (k) => resolveVar(k) !== undefined, unset: (k) => local.unset(k), replaceIn, toObject: () => ({ ...glob.toObject(), ...coll.toObject(), ...env.toObject(), ...data.toObject(), ...local.toObject() }) },
    request, response, test, expect, sendRequest,
    info: { eventName: event, requestName: info.requestName || '', requestId: info.requestId || '', iteration: info.iteration || 0, iterationCount: info.iterationCount || 1 },
    execution: { setNextRequest: (n) => { nextRequest = n; }, skipRequest: () => { skipRequest = true; } },
    cookies: response ? response.cookies : { get: () => undefined, has: () => false, toObject: () => ({}) },
    require: (m) => sandboxRequire(m),
  };
  function sandboxRequire(m) {
    if (m === 'chai') return chai;
    if (m === 'crypto') return crypto;
    if (m === 'buffer') return { Buffer };
    throw new Error(`Module "${m}" is not available in Getman scripts`);
  }

  const legacyTests = {};
  const sandbox = {
    pm, console: sandboxConsole, require: sandboxRequire, Buffer, URL, URLSearchParams, TextEncoder, TextDecoder,
    setTimeout: (fn, ms) => { let t; track(new Promise((res) => { t = setTimeout(() => { try { fn(); } finally { res(); } }, Math.min(ms || 0, 30000)); })); return t; },
    clearTimeout, atob: (s) => Buffer.from(s, 'base64').toString('binary'), btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    structuredClone,
    // Legacy Postman globals
    tests: legacyTests,
    postman: {
      setEnvironmentVariable: (k, val) => env.set(k, val), getEnvironmentVariable: (k) => env.get(k), clearEnvironmentVariable: (k) => env.unset(k),
      setGlobalVariable: (k, val) => glob.set(k, val), getGlobalVariable: (k) => glob.get(k), clearGlobalVariable: (k) => glob.unset(k),
      setNextRequest: (n) => { nextRequest = n; },
    },
    environment: env.toObject(), globals: glob.toObject(), data: data.toObject(), iteration: info.iteration || 0,
    responseBody: payload.response?.bodyText, responseCode: payload.response ? { code: payload.response.status, name: payload.response.statusText } : undefined,
    responseTime: payload.response?.time,
    responseHeaders: payload.response ? Object.fromEntries((payload.response.headers || []).map((h) => [h.key, h.value])) : undefined,
  };

  let error = null;
  if (code.trim()) {
    try {
      const ctx = vm.createContext(sandbox);
      const script = new vm.Script(`(async () => {\n${code}\n})()`, { filename: `${event}-script.js` });
      const p = script.runInContext(ctx, { timeout: 5000 });
      await p;
      const deadline = Date.now() + 30000;
      while (pending.size && Date.now() < deadline) await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 200))]);
      if (pending.size) logs.push({ level: 'warn', args: ['Some async operations did not finish within 30s'] });
    } catch (e) {
      error = (e && e.message) || String(e);
      logs.push({ level: 'error', args: [`${event === 'test' ? 'Test' : 'Pre-request'} script error: ${error}`] });
    }
    for (const [name, passed] of Object.entries(legacyTests)) tests.push({ name, passed: !!passed, error: passed ? '' : 'Assertion failed' });
  }

  return {
    error,
    tests,
    console: logs,
    nextRequest,
    skipRequest,
    variables: { environment: env.toObject(), collection: coll.toObject(), globals: glob.toObject(), local: local.toObject() },
    request: { method: request.method, url: String(request.url.raw), headers: reqHeaders.toJSON(), body: request.body },
  };
}

module.exports = { runScript, dynamicValue };
