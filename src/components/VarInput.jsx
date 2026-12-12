import React, { useRef } from 'react';
import { useStore } from '../store.js';
import { toMap, DYNAMIC_VARS } from '../lib/vars.js';

/** Single-line input that highlights {{variables}} (green = defined, red = undefined). */
export default function VarInput({ value, onChange, placeholder, type = 'text', className = '', onKeyDown, chainVars, autoFocus }) {
  const s = useStore();
  const back = useRef(null);
  const env = s.environments.find((e) => e.id === s.activeEnvId);
  const known = { ...toMap(s.globals), ...(chainVars || {}), ...toMap(env?.values) };

  const parts = [];
  const re = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let last = 0; let m;
  const str = type === 'password' ? '' : value || '';
  while ((m = re.exec(str))) {
    if (m.index > last) parts.push(<span key={last}>{str.slice(last, m.index)}</span>);
    const name = m[1];
    const ok = name in known || DYNAMIC_VARS[name];
    parts.push(<span key={m.index} className={ok ? 'var-ok' : 'var-bad'}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  if (last < str.length) parts.push(<span key={last}>{str.slice(last)}</span>);

  const vars = [...str.matchAll(re)].map((x) => x[1]);
  const title = vars.length ? vars.map((n) => `${n} = ${n in known ? known[n] : DYNAMIC_VARS[n] ? '(dynamic)' : '(undefined)'}`).join('\n') : undefined;

  return (
    <div className={`var-input ${className}`} title={title}>
      {type !== 'password' && <div className="var-back" ref={back} aria-hidden>{parts}{'​'}</div>}
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoFocus={autoFocus}
        className={type === 'password' ? '' : 'var-front'}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => { if (back.current) back.current.scrollLeft = e.target.scrollLeft; }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
