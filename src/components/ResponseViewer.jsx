import React, { useState, useMemo } from 'react';
import CodeEditor from './CodeEditor.jsx';
import { toast } from '../store.js';

export const fmtSize = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(2)} KB` : `${(n / 1048576).toFixed(2)} MB`);
export const statusClass = (s) => (!s ? 'st-err' : s < 300 ? 'st-ok' : s < 400 ? 'st-redir' : 'st-err');

function langOf(ct) {
  if (/json/i.test(ct)) return 'json';
  if (/html/i.test(ct)) return 'html';
  if (/xml/i.test(ct)) return 'xml';
  if (/javascript/i.test(ct)) return 'javascript';
  return 'text';
}

export default function ResponseViewer({ tab }) {
  const [sub, setSub] = useState('body');
  const [view, setView] = useState('pretty');
  const r = tab.response;
  const res = tab.result;

  const body = r?.bodyText || '';
  const lang = langOf(r?.contentType || '');
  const pretty = useMemo(() => {
    if (lang === 'json' || /^\s*[[{]/.test(body)) {
      try { return { text: JSON.stringify(JSON.parse(body), null, 2), lang: 'json' }; } catch { /* not json */ }
    }
    return { text: body, lang };
  }, [body, lang]);

  if (tab.loading) return <div className="response empty"><div className="spinner" /><div className="muted">Sending request…</div></div>;
  if (!r && !res) {
    return (
      <div className="response empty">
        <div className="empty-art">↗</div>
        <div className="muted">Enter the URL and click Send to get a response</div>
        <div className="muted small">Ctrl+Enter send · Ctrl+S save · Ctrl+T new tab · Ctrl+W close tab</div>
      </div>
    );
  }

  const tests = res?.tests || [];
  const passed = tests.filter((t) => t.passed).length;
  const consoleLines = res?.console || [];

  const copy = () => { navigator.clipboard.writeText(view === 'pretty' ? pretty.text : body); toast('Copied to clipboard'); };
  const saveToFile = async () => {
    const ext = r.isBinary ? '' : { json: '.json', html: '.html', xml: '.xml' }[lang] || '.txt';
    const p = r.isBinary ? await window.getman.saveBase64({ defaultPath: 'response', base64: r.bodyBase64 }) : await window.getman.saveText({ defaultPath: 'response' + ext, content: body });
    if (p) toast('Saved to ' + p, 'success');
  };

  const isImage = r?.isBinary && /image\//i.test(r.contentType);

  return (
    <div className="response">
      <div className="resp-bar">
        <div className="subtabs inline">
          {[['body', 'Body'], ['headers', `Headers${r?.headers ? ` (${r.headers.length})` : ''}`], ['cookies', `Cookies${r?.cookies?.length ? ` (${r.cookies.length})` : ''}`], ['tests', `Test Results${tests.length ? ` (${passed}/${tests.length})` : ''}`], ['console', `Console${consoleLines.length ? ` (${consoleLines.length})` : ''}`]].map(([k, l]) => (
            <button key={k} className={`subtab ${sub === k ? 'active' : ''} ${k === 'tests' && tests.length && passed < tests.length ? 'has-fail' : ''}`} onClick={() => setSub(k)}>{l}</button>
          ))}
        </div>
        <div className="spacer" />
        {r?.ok && (
          <div className="resp-meta">
            <span className={`status ${statusClass(r.status)}`}>{r.status} {r.statusText}</span>
            <span className="meta" title={`Time to first byte: ${r.timings?.ttfb} ms\nDownload: ${r.timings?.download} ms\nTotal: ${r.timings?.total} ms`}>{r.time} ms</span>
            <span className="meta" title={`Headers: ${fmtSize(r.size?.headers)}\nBody: ${fmtSize(r.size?.body)}`}>{fmtSize(r.size?.total)}</span>
          </div>
        )}
        {res?.skipped && <span className="status st-redir">Skipped by script</span>}
      </div>

      {(res?.error || (r && !r.ok)) && sub === 'body' && (
        <div className="resp-error">
          <div className="err-title">Could not get response</div>
          <div className="err-msg">{res?.error || r?.error}{r?.code ? ` (${r.code})` : ''}</div>
          <div className="muted small">Check the URL, your network/proxy, or turn off SSL verification for self-signed certificates (Settings).</div>
        </div>
      )}

      {r?.ok && sub === 'body' && (
        <div className="resp-body">
          <div className="body-toolbar">
            {!r.isBinary && ['pretty', 'raw', 'preview'].map((v) => (
              <button key={v} className={`seg ${view === v ? 'on' : ''}`} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
            ))}
            {!r.isBinary && view === 'pretty' && <span className="muted small lang-tag">{pretty.lang.toUpperCase()}</span>}
            <div className="spacer" />
            {r.redirected && <span className="muted small" title={r.finalUrl}>↪ redirected</span>}
            {!r.isBinary && <button className="icon-btn" title="Copy" onClick={copy}>⧉</button>}
            <button className="icon-btn" title="Save response to file" onClick={saveToFile}>⤓</button>
          </div>
          <div className="body-view">
            {r.isBinary ? (
              isImage ? <div className="img-preview"><img src={`data:${r.contentType};base64,${r.bodyBase64}`} alt="response" /></div>
                : <div className="empty-hint">Binary response ({r.contentType || 'unknown type'}, {fmtSize(r.size?.body)}). Use ⤓ to save it.</div>
            ) : view === 'pretty' ? <CodeEditor value={pretty.text} language={pretty.lang} readOnly />
              : view === 'raw' ? <CodeEditor value={body} readOnly />
                : <iframe className="preview" title="preview" sandbox="" srcDoc={lang === 'html' ? body : `<pre style="white-space:pre-wrap;font-family:monospace">${body.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>`} />}
          </div>
        </div>
      )}

      {sub === 'headers' && (
        <div className="scroll">
          <table className="data-table">
            <thead><tr><th>Key</th><th>Value</th></tr></thead>
            <tbody>{(r?.headers || []).map((h, i) => <tr key={i}><td className="mono">{h.key}</td><td className="mono wrap">{h.value}</td></tr>)}</tbody>
          </table>
          {res?.finalRequest && (
            <>
              <div className="section-title">Request sent</div>
              <div className="mono pad small">{res.finalRequest.method} {res.finalRequest.url}</div>
              <table className="data-table">
                <tbody>{(r?.request?.headers || res.finalRequest.headers).map((h, i) => <tr key={i}><td className="mono">{h.key}</td><td className="mono wrap">{h.value}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </div>
      )}

      {sub === 'cookies' && (
        <div className="scroll">
          {r?.cookies?.length ? (
            <table className="data-table">
              <thead><tr><th>Name</th><th>Value</th><th>Domain</th><th>Path</th><th>Expires</th><th>HttpOnly</th><th>Secure</th></tr></thead>
              <tbody>{r.cookies.map((c, i) => <tr key={i}><td className="mono">{c.key}</td><td className="mono wrap">{c.value}</td><td>{c.domain}</td><td>{c.path}</td><td>{c.expires}</td><td>{c.httpOnly ? '✓' : ''}</td><td>{c.secure ? '✓' : ''}</td></tr>)}</tbody>
            </table>
          ) : <div className="empty-hint">No cookies were set by this response</div>}
        </div>
      )}

      {sub === 'tests' && (
        <div className="scroll">
          {tests.length ? tests.map((t, i) => (
            <div key={i} className={`test-row ${t.passed ? 'pass' : 'fail'}`}>
              <span className="test-badge">{t.skipped ? 'SKIP' : t.passed ? 'PASS' : 'FAIL'}</span>
              <span>{t.name}</span>
              {t.source && t.source !== 'request' && <span className="muted small"> · {t.source}</span>}
              {t.error && <span className="test-err"> | {t.error}</span>}
            </div>
          )) : <div className="empty-hint">No tests. Write them in the Tests tab with pm.test().</div>}
        </div>
      )}

      {sub === 'console' && (
        <div className="scroll console">
          {consoleLines.length ? consoleLines.map((c, i) => (
            <div key={i} className={`console-line lvl-${c.level}`}>
              <span className="console-src">{c.source === 'network' ? 'NET' : (c.event === 'prerequest' ? 'PRE' : 'TEST')}</span>
              <pre>{c.args.join(' ')}</pre>
            </div>
          )) : <div className="empty-hint">console.log() output from scripts appears here</div>}
        </div>
      )}
    </div>
  );
}
