// cURL import (parse) — handles bash and Windows cmd quoting styles.
import { newRequest, kv, METHODS } from './model.js';
import { splitUrl, parseQuery, pathVarNames } from './vars.js';

export function tokenize(input) {
  const s = input.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').replace(/`\r?\n/g, ' ');
  const out = [];
  let cur = '';
  let inTok = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { if (inTok) { out.push(cur); cur = ''; inTok = false; } i++; continue; }
    inTok = true;
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      cur += s.slice(i + 1, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
    } else if (c === '$' && s[i + 1] === "'") {
      // ANSI-C quoting $'...'
      i += 2;
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\' && i + 1 < s.length) {
          const n = s[i + 1];
          cur += { n: '\n', t: '\t', r: '\r', "'": "'", '\\': '\\', '"': '"' }[n] ?? n;
          i += 2;
        } else cur += s[i++];
      }
      i++;
    } else if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length && /["\\$`]/.test(s[i + 1])) { cur += s[i + 1]; i += 2; }
        else if (s[i] === '^' && i + 1 < s.length) { cur += s[i + 1]; i += 2; } // cmd escaping
        else cur += s[i++];
      }
      i++;
    } else if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 2; }
    else if (c === '^' && i + 1 < s.length && /[\^&|<>"]/.test(s[i + 1])) { cur += s[i + 1]; i += 2; }
    else { cur += c; i++; }
  }
  if (inTok) out.push(cur);
  return out;
}

const WITH_ARG = new Set(['-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode', '-F', '--form', '--form-string', '-u', '--user', '-b', '--cookie', '-A', '--user-agent', '-e', '--referer', '--url', '-o', '--output', '-m', '--max-time', '--connect-timeout', '-x', '--proxy', '--oauth2-bearer']);

export function isCurl(text) {
  return /^\s*curl(\.exe)?\s/i.test(text || '');
}

export function parseCurl(text) {
  const tokens = tokenize(text.trim());
  if (!tokens.length || !/^curl(\.exe)?$/i.test(tokens[0])) throw new Error('Not a cURL command');
  let method = null;
  let url = '';
  const headers = [];
  const data = [];
  const urlencodedData = [];
  const form = [];
  let user = null;
  let getMode = false;
  let insecure = false;
  let follow = null;
  let bearer = null;

  for (let i = 1; i < tokens.length; i++) {
    let t = tokens[i];
    let val;
    const eq = t.startsWith('--') ? t.indexOf('=') : -1;
    if (eq > 0 && WITH_ARG.has(t.slice(0, eq))) { val = t.slice(eq + 1); t = t.slice(0, eq); }
    else if (/^-[XHdFubAe]./.test(t) && !t.startsWith('--')) { val = t.slice(2); t = t.slice(0, 2); }
    else if (WITH_ARG.has(t)) val = tokens[++i] ?? '';

    switch (t) {
      case '-X': case '--request': method = val.toUpperCase(); break;
      case '-H': case '--header': {
        const k = val.indexOf(':');
        if (k > 0) headers.push(kv(val.slice(0, k).trim(), val.slice(k + 1).trim()));
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': data.push(val); break;
      case '--data-urlencode': urlencodedData.push(val); break;
      case '-F': case '--form': case '--form-string': {
        const k = val.indexOf('=');
        const key = val.slice(0, k); const v = val.slice(k + 1);
        if (t !== '--form-string' && v.startsWith('@')) form.push(kv(key, '', { type: 'file', src: v.slice(1).split(';')[0] }));
        else form.push(kv(key, v.replace(/^"|"$/g, ''), { type: 'text' }));
        break;
      }
      case '-u': case '--user': user = val; break;
      case '-b': case '--cookie': headers.push(kv('Cookie', val)); break;
      case '-A': case '--user-agent': headers.push(kv('User-Agent', val)); break;
      case '-e': case '--referer': headers.push(kv('Referer', val)); break;
      case '--oauth2-bearer': bearer = val; break;
      case '--url': url = val; break;
      case '-G': case '--get': getMode = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '-k': case '--insecure': insecure = true; break;
      case '-L': case '--location': follow = true; break;
      default:
        if (!t.startsWith('-') && !url) url = t;
    }
  }

  const req = newRequest({ name: '' });
  if (getMode && (data.length || urlencodedData.length)) {
    const q = [...data, ...urlencodedData].join('&');
    url += (url.includes('?') ? '&' : '?') + q;
  } else if (form.length) {
    req.body.mode = 'formdata';
    req.body.formdata = form;
  } else if (urlencodedData.length) {
    req.body.mode = 'urlencoded';
    req.body.urlencoded = [...data.join('&').split('&').filter(Boolean), ...urlencodedData].map((p) => {
      const k = p.indexOf('=');
      return k >= 0 ? kv(p.slice(0, k), safeDecode(p.slice(k + 1))) : kv(p, '');
    });
  } else if (data.length) {
    const raw = data.join('&');
    const ct = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value || '';
    req.body.mode = 'raw';
    req.body.raw = raw;
    if (/json/i.test(ct) || /^\s*[[{]/.test(raw)) {
      req.body.rawLanguage = 'json';
      try { req.body.raw = JSON.stringify(JSON.parse(raw), null, 2); } catch { /* keep as-is */ }
    } else if (/xml/i.test(ct)) req.body.rawLanguage = 'xml';
    else if (/x-www-form-urlencoded/i.test(ct) || (!ct && /^[^=\s&]+=[^&]*(&[^=\s&]+=[^&]*)*$/.test(raw))) {
      req.body.mode = 'urlencoded';
      req.body.urlencoded = raw.split('&').map((p) => { const k = p.indexOf('='); return kv(safeDecode(p.slice(0, k)), safeDecode(p.slice(k + 1))); });
    } else req.body.rawLanguage = 'text';
  }

  req.method = method && METHODS.includes(method) ? method : method || (req.body.mode !== 'none' ? 'POST' : 'GET');
  req.url = url;
  req.headers = headers;
  const { query } = splitUrl(url);
  req.params = parseQuery(query).map((p) => kv(p.key, p.value));
  req.pathVars = pathVarNames(url).map((n) => kv(n, ''));
  if (user != null) {
    const k = user.indexOf(':');
    req.auth = { type: 'basic', username: k >= 0 ? user.slice(0, k) : user, password: k >= 0 ? user.slice(k + 1) : '' };
  } else if (bearer) req.auth = { type: 'bearer', token: bearer };
  else req.auth = { type: 'none' };
  if (insecure) req.settings.verifySSL = false;
  if (follow) req.settings.followRedirects = true;
  req.name = nameFromUrl(url) || 'Imported cURL';
  return req;
}

const safeDecode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };

export function nameFromUrl(url) {
  const { base } = splitUrl(url || '');
  const p = base.replace(/^[a-z]+:\/\/[^/]*/i, '').split('/').filter(Boolean);
  return p.length ? p.slice(-2).join('/') : base.replace(/^[a-z]+:\/\//i, '');
}
