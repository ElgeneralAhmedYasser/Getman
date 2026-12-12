// {{variable}} resolution and URL/query helpers.
const VAR_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

const rnd = (n) => Math.floor(Math.random() * n);
const WORDS = ['alpha', 'bravo', 'delta', 'echo', 'nova', 'orbit', 'pixel', 'quartz', 'river', 'sierra'];
export const DYNAMIC_VARS = {
  $guid: () => crypto.randomUUID(),
  $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(rnd(1001)),
  $randomBoolean: () => String(Math.random() < 0.5),
  $randomEmail: () => `${WORDS[rnd(10)]}.${rnd(10000)}@example.com`,
  $randomUserName: () => `${WORDS[rnd(10)]}${rnd(1000)}`,
  $randomFirstName: () => ['Ahmed', 'Sara', 'Omar', 'Mona', 'Youssef', 'Laila'][rnd(6)],
  $randomLastName: () => ['Hassan', 'Ali', 'Mostafa', 'Ibrahim', 'Saleh', 'Nour'][rnd(6)],
  $randomWord: () => WORDS[rnd(10)],
  $randomPhoneNumber: () => `+20 1${rnd(3)}${String(rnd(1e8)).padStart(8, '0')}`,
  $randomIP: () => `${rnd(256)}.${rnd(256)}.${rnd(256)}.${rnd(256)}`,
  $randomPrice: () => (Math.random() * 1000).toFixed(2),
  $randomColor: () => ['red', 'green', 'blue', 'orange', 'purple'][rnd(5)],
};

export const toMap = (list) => {
  const m = {};
  for (const r of list || []) if (r && r.enabled !== false && r.key) m[r.key] = r.value ?? '';
  return m;
};

/** scopes: { local, data, environment, collection, globals } (plain maps). Highest priority first. */
export function lookup(scopes, key) {
  for (const s of ['local', 'data', 'environment', 'collection', 'globals']) {
    const m = scopes?.[s];
    if (m && Object.prototype.hasOwnProperty.call(m, key)) return m[key];
  }
  return undefined;
}

export function resolve(str, scopes, depth = 0) {
  if (str == null) return str;
  const s = String(str);
  if (!s.includes('{{')) return s;
  const out = s.replace(VAR_RE, (m, key) => {
    const v = lookup(scopes, key);
    if (v !== undefined) return String(v);
    if (DYNAMIC_VARS[key]) return DYNAMIC_VARS[key]();
    return m;
  });
  return depth < 5 && out !== s && out.includes('{{') ? resolve(out, scopes, depth + 1) : out;
}

export function findVars(str) {
  const out = [];
  String(str || '').replace(VAR_RE, (_m, k) => { out.push(k); return _m; });
  return out;
}

// ---- URL <-> params sync (kept as raw text so {{vars}} survive) ----
export function splitUrl(url) {
  const s = url || '';
  const hashIdx = s.indexOf('#');
  const noHash = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
  const hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
  const q = noHash.indexOf('?');
  return q >= 0 ? { base: noHash.slice(0, q), query: noHash.slice(q + 1), hash } : { base: noHash, query: null, hash };
}

export function parseQuery(query) {
  if (query == null || query === '') return [];
  return query.split('&').map((pair) => {
    const i = pair.indexOf('=');
    return i >= 0 ? { key: pair.slice(0, i), value: pair.slice(i + 1) } : { key: pair, value: '' };
  });
}

export function buildUrl(base, params, hash = '') {
  const q = (params || []).filter((p) => p.enabled !== false && (p.key || p.value)).map((p) => (p.value === '' && !p._eq ? p.key : `${p.key}=${p.value}`));
  return base + (q.length ? '?' + q.join('&') : '') + hash;
}

export function pathVarNames(url) {
  const { base } = splitUrl(url);
  const noProto = base.replace(/^[a-z]+:\/\/[^/]*/i, '');
  const out = [];
  for (const seg of noProto.split('/')) if (/^:[A-Za-z_][\w-]*$/.test(seg)) out.push(seg.slice(1));
  return out;
}

export function applyPathVars(url, pathVars) {
  const map = toMap(pathVars);
  const { base, query, hash } = splitUrl(url);
  const m = base.match(/^([a-z]+:\/\/[^/]*)?(.*)$/i);
  const origin = m[1] || '';
  const rest = m[2].split('/').map((seg) => (/^:[A-Za-z_][\w-]*$/.test(seg) && map[seg.slice(1)] !== undefined && map[seg.slice(1)] !== '' ? encodeURIComponent(map[seg.slice(1)]) : seg)).join('/');
  return origin + rest + (query != null ? '?' + query : '') + hash;
}

/** Percent-encode characters that are invalid in a URL while leaving existing escapes alone. */
export function encodeUrl(url) {
  try { return encodeURI(decodeURI(url)); } catch { return encodeURI(url); }
}
