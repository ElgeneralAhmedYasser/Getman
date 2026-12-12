import React, { useState } from 'react';
import { useStore, updateTab, getState, setState, toast } from '../store.js';
import { findNode, flattenRequests, methodColor, updateNode } from '../lib/model.js';
import { executeRequest, mergeKV } from '../lib/execute.js';
import { toMap } from '../lib/vars.js';
import { parseDataFile } from '../lib/csv.js';
import { statusClass } from './ResponseViewer.jsx';

const aborts = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Runner({ tab }) {
  const s = useStore();
  const cfg = { iterations: 1, delay: 0, stopOnFail: false, persist: true, envId: s.activeEnvId, ...tab };
  const set = (patch) => updateTab(tab.id, patch);
  const [open, setOpen] = useState({});

  const targets = [];
  const walk = (n, depth) => { if (n.type === 'request') return; targets.push({ id: n.id, label: `${'  '.repeat(depth)}${depth ? '📁 ' : '🗂 '}${n.name}` }); (n.items || []).forEach((c) => walk(c, depth + 1)); };
  s.collections.forEach((c) => walk(c, 0));
  const target = cfg.runTarget && findNode(s.collections, cfg.runTarget)?.node;
  const reqs = target ? flattenRequests(target).filter((r) => r.kind !== 'ws') : [];

  const loadData = async () => {
    const files = await window.getman.openText({ filters: [{ name: 'Data', extensions: ['csv', 'json'] }] });
    if (!files?.[0]) return;
    try {
      const rows = parseDataFile(files[0].name, files[0].content);
      set({ dataFile: { name: files[0].name, rows }, iterations: rows.length || 1 });
      toast(`Loaded ${rows.length} rows`, 'success');
    } catch (e) { toast('Could not read data file: ' + e.message, 'error'); }
  };

  const run = async () => {
    if (!target || !reqs.length) return toast('Choose a collection or folder that has requests', 'error');
    aborts[tab.id] = false;
    const st = getState();
    const env = st.environments.find((e) => e.id === cfg.envId);
    const collNode = findNode(st.collections, target.id);
    const collection = collNode.path[0] || collNode.node;
    const before = { environment: toMap(env?.values), collection: toMap(collection.variables), globals: toMap(st.globals) };
    let scopes = { ...before };
    const results = [];
    const started = Date.now();
    const summary = () => {
      const tests = results.flatMap((r) => r.tests);
      return { passed: tests.filter((t) => t.passed).length, failed: tests.filter((t) => !t.passed).length, requests: results.length, errors: results.filter((r) => r.error).length, ms: Date.now() - started };
    };
    set({ running: true, runResult: { results, summary: summary() } });
    const iterations = Math.max(1, Number(cfg.iterations) || 1);
    const names = reqs.map((r) => r.name);
    let stop = false;
    for (let it = 0; it < iterations && !stop; it++) {
      const row = cfg.dataFile?.rows?.[it % (cfg.dataFile.rows.length || 1)] || {};
      let idx = 0; let guard = 0;
      while (idx < reqs.length && guard++ < 5000) {
        if (aborts[tab.id]) { stop = true; break; }
        const req = reqs[idx];
        const chain = findNode(getState().collections, req.id)?.path || [];
        const res = await executeRequest({ request: req, chain, scopes: { ...scopes, data: row, local: {} }, settings: getState().settings, info: { iteration: it, iterationCount: iterations } });
        scopes = { environment: res.scopes.environment, collection: res.scopes.collection, globals: res.scopes.globals };
        results.push({ iteration: it, name: req.name, method: req.method, url: res.finalRequest?.url || req.url, status: res.response?.ok ? res.response.status : null, statusText: res.response?.statusText, time: res.response?.time, size: res.response?.size?.total, tests: res.tests, error: res.error, skipped: res.skipped, console: res.console });
        set({ runResult: { results: [...results], summary: summary() } });
        if (cfg.stopOnFail && (res.error || res.tests.some((t) => !t.passed))) { stop = true; break; }
        if (res.nextRequest !== undefined) {
          if (res.nextRequest === null) break;
          const j = names.indexOf(res.nextRequest);
          if (j < 0) break;
          idx = j;
        } else idx++;
        if (cfg.delay > 0) await sleep(Number(cfg.delay));
      }
    }
    if (cfg.persist) {
      setState((s2) => ({
        environments: s2.environments.map((e) => (e.id === cfg.envId ? { ...e, values: mergeKV(e.values, before.environment, scopes.environment) } : e)),
        globals: mergeKV(s2.globals, before.globals, scopes.globals),
        collections: updateNode(s2.collections, collection.id, (c) => ({ ...c, variables: mergeKV(c.variables, before.collection, scopes.collection) })),
      }));
    }
    set({ running: false, runResult: { results: [...results], summary: summary(), done: true, stopped: stop } });
  };

  const exportResults = async () => {
    const p = await window.getman.saveText({ defaultPath: `getman-run-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, content: JSON.stringify({ target: target?.name, ...cfg.runResult, results: cfg.runResult.results.map(({ console: _c, ...r }) => r) }, null, 2) });
    if (p) toast('Exported to ' + p, 'success');
  };

  const rr = cfg.runResult;
  return (
    <div className="page runner">
      <div className="runner-cfg">
        <h2>Collection Runner</h2>
        <label className="field-label">Collection / folder</label>
        <select value={cfg.runTarget || ''} onChange={(e) => set({ runTarget: e.target.value })}>
          <option value="">Select…</option>
          {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <label className="field-label">Environment</label>
        <select value={cfg.envId || ''} onChange={(e) => set({ envId: e.target.value || null })}>
          <option value="">No environment</option>
          {s.environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <div className="two">
          <div><label className="field-label">Iterations</label><input type="number" min="1" value={cfg.iterations} onChange={(e) => set({ iterations: e.target.value })} /></div>
          <div><label className="field-label">Delay (ms)</label><input type="number" min="0" value={cfg.delay} onChange={(e) => set({ delay: e.target.value })} /></div>
        </div>
        <label className="field-label">Data file (CSV / JSON)</label>
        <div className="row-gap">
          <button className="btn small" onClick={loadData}>Select file</button>
          {cfg.dataFile && <span className="muted small">{cfg.dataFile.name} · {cfg.dataFile.rows.length} rows <a onClick={() => set({ dataFile: null })}>✕</a></span>}
        </div>
        <label className="check"><input type="checkbox" checked={cfg.persist} onChange={(e) => set({ persist: e.target.checked })} /> Save variable changes after the run</label>
        <label className="check"><input type="checkbox" checked={cfg.stopOnFail} onChange={(e) => set({ stopOnFail: e.target.checked })} /> Stop run on error or failed test</label>
        {cfg.running
          ? <button className="btn danger wide" onClick={() => { aborts[tab.id] = true; }}>Stop</button>
          : <button className="btn primary wide" onClick={run} disabled={!reqs.length}>Run {target ? target.name : ''}</button>}
        {target && (
          <div className="run-order">
            <div className="field-label">Run order ({reqs.length})</div>
            {reqs.map((r) => <div key={r.id} className="run-item"><span className="m-tag" style={{ color: methodColor(r.method) }}>{r.method}</span> {r.name}</div>)}
          </div>
        )}
      </div>
      <div className="runner-results">
        {!rr && <div className="empty-hint">Choose a collection and click Run. Tests from pm.test() are collected per request.</div>}
        {rr && (
          <>
            <div className="run-summary">
              <span className="pill ok">Passed {rr.summary.passed}</span>
              <span className="pill bad">Failed {rr.summary.failed}</span>
              <span className="pill">Requests {rr.summary.requests}</span>
              {rr.summary.errors > 0 && <span className="pill bad">Errors {rr.summary.errors}</span>}
              <span className="pill">{rr.summary.ms < 1000 ? `${rr.summary.ms} ms` : `${(rr.summary.ms / 1000).toFixed(1)} s`}</span>
              {cfg.running && <span className="spinner small" />}
              {rr.stopped && <span className="muted">Stopped</span>}
              <div className="spacer" />
              {rr.done && <button className="btn small" onClick={exportResults}>Export results</button>}
            </div>
            <div className="scroll">
              {rr.results.map((r, i) => (
                <div key={i} className="run-res">
                  <div className="run-res-head" onClick={() => setOpen({ ...open, [i]: !open[i] })}>
                    <span className="muted small">#{r.iteration + 1}</span>
                    <span className="m-tag" style={{ color: methodColor(r.method) }}>{r.method}</span>
                    <b>{r.name}</b>
                    <span className="muted small ellipsis">{r.url}</span>
                    <div className="spacer" />
                    {r.skipped ? <span className="muted">skipped</span> : r.error ? <span className="status st-err">{r.error}</span> : <span className={`status ${statusClass(r.status)}`}>{r.status} {r.statusText}</span>}
                    {r.time != null && <span className="meta">{r.time} ms</span>}
                  </div>
                  {r.tests.map((t, j) => (
                    <div key={j} className={`test-row ${t.passed ? 'pass' : 'fail'} indent`}>
                      <span className="test-badge">{t.passed ? 'PASS' : 'FAIL'}</span> {t.name}{t.error && <span className="test-err"> | {t.error}</span>}
                    </div>
                  ))}
                  {open[i] && r.console?.length > 0 && (
                    <div className="console indent">{r.console.map((c, k) => <div key={k} className={`console-line lvl-${c.level}`}><pre>{c.args.join(' ')}</pre></div>)}</div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
