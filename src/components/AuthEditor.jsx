import React from 'react';
import VarInput from './VarInput.jsx';

const TYPES = [
  ['inherit', 'Inherit auth from parent'],
  ['none', 'No Auth'],
  ['bearer', 'Bearer Token'],
  ['basic', 'Basic Auth'],
  ['apikey', 'API Key'],
  ['oauth2', 'OAuth 2.0 (access token)'],
];

export default function AuthEditor({ auth = { type: 'inherit' }, onChange, allowInherit = true, inheritedFrom }) {
  const set = (patch) => onChange({ ...auth, ...patch });
  const types = allowInherit ? TYPES : TYPES.filter(([t]) => t !== 'inherit');
  return (
    <div className="auth-editor">
      <div className="auth-left">
        <label className="field-label">Auth Type</label>
        <select value={auth.type} onChange={(e) => onChange({ type: e.target.value })}>
          {types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <p className="hint">
          {auth.type === 'inherit' && `This request uses the authorization of its parent${inheritedFrom ? ` (${inheritedFrom})` : ''}.`}
          {auth.type === 'none' && 'This request does not use any authorization.'}
          {auth.type === 'bearer' && 'The Authorization header will be generated as "Bearer <token>".'}
          {auth.type === 'basic' && 'Username and password are base64-encoded into the Authorization header.'}
          {auth.type === 'apikey' && 'The key/value pair is added as a header or query parameter.'}
          {auth.type === 'oauth2' && 'Paste an access token (or set it from a script with pm.environment.set). It is sent in the Authorization header.'}
        </p>
        <p className="hint">Tip: use variables like {'{{token}}'} to keep secrets in environments.</p>
      </div>
      <div className="auth-right">
        {auth.type === 'bearer' && <Row label="Token"><VarInput value={auth.token || ''} onChange={(v) => set({ token: v })} placeholder="Token" /></Row>}
        {auth.type === 'basic' && (
          <>
            <Row label="Username"><VarInput value={auth.username || ''} onChange={(v) => set({ username: v })} placeholder="Username" /></Row>
            <Row label="Password"><VarInput value={auth.password || ''} onChange={(v) => set({ password: v })} placeholder="Password" type="password" /></Row>
          </>
        )}
        {auth.type === 'apikey' && (
          <>
            <Row label="Key"><VarInput value={auth.key || ''} onChange={(v) => set({ key: v })} placeholder="X-API-Key" /></Row>
            <Row label="Value"><VarInput value={auth.value || ''} onChange={(v) => set({ value: v })} placeholder="Value" /></Row>
            <Row label="Add to">
              <select value={auth.in || 'header'} onChange={(e) => set({ in: e.target.value })}>
                <option value="header">Header</option>
                <option value="query">Query Params</option>
              </select>
            </Row>
          </>
        )}
        {auth.type === 'oauth2' && (
          <>
            <Row label="Access Token"><VarInput value={auth.accessToken || ''} onChange={(v) => set({ accessToken: v })} placeholder="Access token" /></Row>
            <Row label="Header Prefix"><input value={auth.headerPrefix ?? 'Bearer'} onChange={(e) => set({ headerPrefix: e.target.value })} /></Row>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="form-row">
      <label>{label}</label>
      <div className="form-ctl">{children}</div>
    </div>
  );
}
