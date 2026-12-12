import React, { useRef } from 'react';
import { uid } from '../lib/model.js';

/**
 * Editable key/value table with a trailing blank row (Postman-style).
 * options: { fileColumn, secretColumn, descColumn, keyPlaceholder, valuePlaceholder, onPickFile, readOnlyKeys }
 */
export default function KeyValueEditor({ rows = [], onChange, fileColumn = false, secretColumn = false, descColumn = true, keyPlaceholder = 'Key', valuePlaceholder = 'Value', onPickFile, readOnlyKeys = false, allowAdd = true }) {
  const nextId = useRef(uid());
  const list = allowAdd ? [...rows, { id: nextId.current, key: '', value: '', enabled: true, description: '', _new: true }] : rows;

  const set = (i, patch) => {
    if (list[i]._new) {
      const row = { id: nextId.current, key: '', value: '', enabled: true, description: '', ...(fileColumn ? { type: 'text' } : {}), ...patch };
      nextId.current = uid();
      onChange([...rows, row]);
    } else onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const remove = (i) => onChange(rows.filter((_, j) => j !== i));
  const allOn = rows.length > 0 && rows.every((r) => r.enabled !== false);

  return (
    <table className="kv">
      <thead>
        <tr>
          <th className="kv-check">
            {rows.length > 0 && <input type="checkbox" checked={allOn} onChange={(e) => onChange(rows.map((r) => ({ ...r, enabled: e.target.checked })))} />}
          </th>
          <th>Key</th>
          <th>Value</th>
          {descColumn && <th>Description</th>}
          <th className="kv-act" />
        </tr>
      </thead>
      <tbody>
        {list.map((r, i) => (
          <tr key={r.id || i} className={r.enabled === false ? 'off' : ''}>
            <td className="kv-check">{!r._new && <input type="checkbox" checked={r.enabled !== false} onChange={(e) => set(i, { enabled: e.target.checked })} />}</td>
            <td>
              <div className="kv-keycell">
                <input value={r.key} readOnly={readOnlyKeys && !r._new} placeholder={keyPlaceholder} onChange={(e) => set(i, { key: e.target.value })} spellCheck={false} />
                {fileColumn && !r._new && (
                  <select className="kv-type" value={r.type || 'text'} onChange={(e) => set(i, { type: e.target.value })}>
                    <option value="text">Text</option>
                    <option value="file">File</option>
                  </select>
                )}
              </div>
            </td>
            <td>
              {fileColumn && r.type === 'file' ? (
                <button className="btn small file-btn" onClick={async () => { const f = await onPickFile?.(); if (f) set(i, { src: f.path }); }} title={r.src}>
                  {r.src ? r.src.split(/[\\/]/).pop() : 'Select file…'}
                </button>
              ) : (
                <input
                  type={secretColumn && r.secret ? 'password' : 'text'}
                  value={r.value ?? ''}
                  placeholder={valuePlaceholder}
                  onChange={(e) => set(i, { value: e.target.value })}
                  spellCheck={false}
                />
              )}
            </td>
            {descColumn && <td><input value={r.description || ''} placeholder="Description" onChange={(e) => set(i, { description: e.target.value })} /></td>}
            <td className="kv-act">
              {!r._new && (
                <span className="kv-actions">
                  {secretColumn && <button className="icon-btn" title={r.secret ? 'Show value' : 'Mark as secret'} onClick={() => set(i, { secret: !r.secret })}>{r.secret ? '🔒' : '🔓'}</button>}
                  <button className="icon-btn" title="Delete" onClick={() => remove(i)}>✕</button>
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
