// HTTP engine: runs in the Electron main process (no CORS limits, full control over TLS/proxy).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { request, Agent, ProxyAgent, FormData, Headers } = require('undici');
const { CookieJar } = require('tough-cookie');

let cookieJar = new CookieJar();
const inflight = new Map(); // id -> AbortController
const dispatchers = new Map();

function getDispatcher({ verifySSL = true, proxy = '' } = {}) {
  const key = `${verifySSL}|${proxy}`;
  if (!dispatchers.has(key)) {
    const tls = { rejectUnauthorized: !!verifySSL };
    dispatchers.set(
      key,
      proxy ? new ProxyAgent({ uri: proxy, requestTls: tls, proxyTls: tls }) : new Agent({ connect: tls })
    );
  }
  return dispatchers.get(key);
}

const RAW_TYPES = {
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  text: 'text/plain',
  javascript: 'application/javascript',
};

function enabled(list) {
  return (list || []).filter((x) => x && x.enabled !== false && (x.key || '').trim() !== '');
}

function buildBody(body, headers) {
  const mode = body?.mode || 'none';
  const hasCT = headers.has('content-type');
  const setCT = (v) => { if (!hasCT) headers.set('content-type', v); };
  switch (mode) {
    case 'raw':
    case 'json': {
      const lang = mode === 'json' ? 'json' : body.rawLanguage || 'text';
      setCT(RAW_TYPES[lang] || 'text/plain');
      return body.raw ?? '';
    }
    case 'urlencoded': {
      const p = new URLSearchParams();
      for (const f of enabled(body.urlencoded)) p.append(f.key, f.value ?? '');
      setCT('application/x-www-form-urlencoded');
      return p.toString();
    }
    case 'formdata': {
      const fd = new FormData();
      for (const f of enabled(body.formdata)) {
        if (f.type === 'file') {
          if (!f.src) continue;
          const buf = fs.readFileSync(f.src);
          fd.append(f.key, new Blob([buf], f.contentType ? { type: f.contentType } : {}), path.basename(f.src));
        } else {
          fd.append(f.key, f.value ?? '');
        }
      }
      headers.delete('content-type'); // boundary must be generated
      return fd;
    }
    case 'binary': {
      if (!body.binaryPath) return undefined;
      setCT('application/octet-stream');
      return fs.readFileSync(body.binaryPath);
    }
    case 'graphql': {
      let variables = {};
      const v = (body.graphql?.variables || '').trim();
      if (v) {
        try { variables = JSON.parse(v); } catch { throw new Error('GraphQL variables are not valid JSON'); }
      }
      setCT('application/json');
      return JSON.stringify({ query: body.graphql?.query || '', variables });
    }
    default:
      return undefined;
  }
}

function isTextual(ct, buf) {
  if (/json|xml|text|javascript|html|x-www-form-urlencoded|graphql|yaml|csv/i.test(ct)) return true;
  if (/image|audio|video|octet-stream|pdf|zip|font/i.test(ct)) return false;
  // heuristic: no NUL bytes in the first 1KB
  const n = Math.min(buf.length, 1024);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}

/**
 * req: { id, method, url, headers:[{key,value,enabled}], body, settings:{timeout, verifySSL, followRedirects, proxy, sendCookies} }
 * All {{variables}} must already be resolved by the caller.
 */
async function send(req) {
  const id = req.id || String(Date.now());
  const s = req.settings || {};
  const controller = new AbortController();
  inflight.set(id, controller);
  let timer;
  if (s.timeout > 0) timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${s.timeout} ms`)), s.timeout);

  const t0 = performance.now();
  try {
    let url = (req.url || '').trim();
    if (!url) throw new Error('URL is empty');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
    new URL(url); // validate

    const headers = new Headers();
    for (const h of enabled(req.headers)) headers.append(h.key.trim(), h.value ?? '');
    if (!headers.has('user-agent')) headers.set('user-agent', 'Getman/1.0');
    if (!headers.has('accept')) headers.set('accept', '*/*');
    if (!headers.has('accept-encoding')) headers.set('accept-encoding', 'gzip, deflate, br');

    if (s.sendCookies !== false && !headers.has('cookie')) {
      const c = await cookieJar.getCookieString(url).catch(() => '');
      if (c) headers.set('cookie', c);
    }

    const method = (req.method || 'GET').toUpperCase();
    let body = ['GET', 'HEAD'].includes(method) && (req.body?.mode || 'none') === 'none' ? undefined : buildBody(req.body, headers);

    const sentHeaders = [];
    headers.forEach((v, k) => sentHeaders.push({ key: k, value: v }));

    const hdrObj = {};
    headers.forEach((v, k) => { hdrObj[k] = v; });
    if (body instanceof FormData) {
      // Serialise multipart with a generated boundary (undici.request has no automatic FormData encoding).
      const enc = new Response(body);
      hdrObj['content-type'] = enc.headers.get('content-type');
      sentHeaders.push({ key: 'content-type', value: hdrObj['content-type'] });
      body = Buffer.from(await enc.arrayBuffer());
    }
    const res = await request(url, {
      method,
      headers: hdrObj,
      body,
      maxRedirections: s.followRedirects === false ? 0 : 10,
      signal: controller.signal,
      dispatcher: getDispatcher(s),
    });
    const tHeaders = performance.now();
    let buf = Buffer.from(await res.body.arrayBuffer());
    const tEnd = performance.now();
    const rawHeaders = res.headers;
    const encoding = String(rawHeaders['content-encoding'] || '').toLowerCase().trim();
    try {
      if (encoding === 'gzip' || encoding === 'x-gzip') buf = zlib.gunzipSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
      else if (encoding === 'deflate') { try { buf = zlib.inflateSync(buf); } catch { buf = zlib.inflateRawSync(buf); } }
      else if (encoding === 'br') buf = zlib.brotliDecompressSync(buf);
    } catch { /* leave body as received */ }
    const history = res.context?.history || [];
    const finalUrl = history.length ? String(history[history.length - 1]) : url;
    const statusText = require('http').STATUS_CODES[res.statusCode] || '';
    res.status = res.statusCode;
    res.statusText = statusText;
    res.url = finalUrl;
    res.redirected = history.length > 1;
    res.headers = { forEach: (fn) => { for (const [k, v] of Object.entries(rawHeaders)) { if (Array.isArray(v)) v.forEach((x) => fn(x, k)); else fn(v, k); } }, get: (k) => { const v = rawHeaders[k.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null; }, getSetCookie: () => { const v = rawHeaders['set-cookie']; return v ? (Array.isArray(v) ? v : [v]) : []; } };

    const resHeaders = [];
    res.headers.forEach((v, k) => { if (k !== 'set-cookie') resHeaders.push({ key: k, value: v }); });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) resHeaders.push({ key: 'set-cookie', value: sc });

    const cookies = [];
    for (const sc of setCookies) {
      try {
        const c = await cookieJar.setCookie(sc, res.url || url, { ignoreError: true });
        if (c) cookies.push(cookieToJSON(c));
      } catch { /* ignore bad cookies */ }
    }

    const ct = res.headers.get('content-type') || '';
    const textual = isTextual(ct, buf);
    const headerBytes = resHeaders.reduce((n, h) => n + h.key.length + String(h.value).length + 4, 0);

    return {
      ok: true,
      status: res.status,
      statusText: res.statusText || '',
      headers: resHeaders,
      cookies,
      contentType: ct,
      isBinary: !textual,
      bodyText: textual ? buf.toString('utf8') : '',
      bodyBase64: textual ? '' : buf.length <= 25 * 1024 * 1024 ? buf.toString('base64') : '',
      size: { body: buf.length, headers: headerBytes, total: buf.length + headerBytes },
      time: Math.round(tEnd - t0),
      timings: { ttfb: Math.round(tHeaders - t0), download: Math.round(tEnd - tHeaders), total: Math.round(tEnd - t0) },
      finalUrl: res.url || url,
      redirected: !!res.redirected,
      request: { method, url, headers: sentHeaders },
    };
  } catch (err) {
    const cause = err && err.cause;
    let message = err?.message || String(err);
    if (controller.signal.aborted) message = controller.signal.reason?.message || 'Request cancelled';
    else if (cause?.message) message = `${message}: ${cause.message}`;
    return { ok: false, error: message, code: cause?.code || err?.code || '', time: Math.round(performance.now() - t0) };
  } finally {
    clearTimeout(timer);
    inflight.delete(id);
  }
}

function cancel(id) {
  const c = inflight.get(id);
  if (c) c.abort(new Error('Request cancelled'));
  return !!c;
}

function cookieToJSON(c) {
  return {
    key: c.key, value: c.value, domain: c.domain, path: c.path,
    expires: c.expires && c.expires !== 'Infinity' ? new Date(c.expires).toISOString() : 'Session',
    httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite || '',
  };
}

async function listCookies() {
  const all = await cookieJar.store.getAllCookies();
  return all.map(cookieToJSON);
}
async function clearCookies(domain) {
  if (!domain) { cookieJar = new CookieJar(); return; }
  const all = await cookieJar.store.getAllCookies();
  for (const c of all) if (c.domain === domain) await cookieJar.store.removeCookie(c.domain, c.path, c.key);
}
async function deleteCookie({ domain, path: p, key }) {
  await cookieJar.store.removeCookie(domain, p, key);
}
async function addCookie({ url, cookie }) {
  await cookieJar.setCookie(cookie, url);
}
function serializeCookies() {
  try { return cookieJar.serializeSync(); } catch { return null; }
}
function loadCookies(serialized) {
  try { if (serialized) cookieJar = CookieJar.deserializeSync(serialized); } catch { cookieJar = new CookieJar(); }
}

module.exports = { send, cancel, listCookies, clearCookies, deleteCookie, addCookie, serializeCookies, loadCookies };
