import React from 'react';
import CodeEditor from './CodeEditor.jsx';

const PRE_SNIPPETS = [
  ['Set an environment variable', "pm.environment.set('variable_key', 'variable_value');"],
  ['Get an environment variable', "pm.environment.get('variable_key');"],
  ['Set a global variable', "pm.globals.set('variable_key', 'variable_value');"],
  ['Set a collection variable', "pm.collectionVariables.set('variable_key', 'variable_value');"],
  ['Add a header', "pm.request.headers.add({ key: 'X-Request-Id', value: pm.variables.replaceIn('{{$guid}}') });"],
  ['Timestamp variable', "pm.variables.set('now', new Date().toISOString());"],
  ['Fetch a token first', `const res = await pm.sendRequest({
  url: pm.environment.get('baseUrl') + '/auth/login',
  method: 'POST',
  header: { 'Content-Type': 'application/json' },
  body: { mode: 'raw', raw: JSON.stringify({ username: 'user', password: 'pass' }) }
});
pm.environment.set('token', res.json().token);`],
  ['HMAC signature', `const crypto = require('crypto');
const sig = crypto.createHmac('sha256', pm.environment.get('secret') || 'secret')
  .update(pm.request.body?.raw || '').digest('hex');
pm.request.headers.upsert({ key: 'X-Signature', value: sig });`],
  ['Skip this request', 'pm.execution.skipRequest();'],
];

const TEST_SNIPPETS = [
  ['Status code is 200', "pm.test('Status code is 200', () => {\n  pm.response.to.have.status(200);\n});"],
  ['Status is 2xx', "pm.test('Successful response', () => {\n  pm.response.to.be.success;\n});"],
  ['Response time < 500ms', "pm.test('Response time is less than 500ms', () => {\n  pm.expect(pm.response.responseTime).to.be.below(500);\n});"],
  ['Body contains string', "pm.test('Body contains string', () => {\n  pm.expect(pm.response.text()).to.include('string_you_want_to_search');\n});"],
  ['JSON value check', "pm.test('JSON value check', () => {\n  const json = pm.response.json();\n  pm.expect(json.value).to.eql(100);\n});"],
  ['Content-Type header', "pm.test('Content-Type is JSON', () => {\n  pm.response.to.have.header('Content-Type');\n  pm.expect(pm.response.headers.get('Content-Type')).to.include('application/json');\n});"],
  ['Save value to env', "const json = pm.response.json();\npm.environment.set('token', json.token);"],
  ['Array length', "pm.test('Has items', () => {\n  pm.expect(pm.response.json()).to.be.an('array').that.is.not.empty;\n});"],
  ['Set next request', "pm.execution.setNextRequest('Request name'); // null to stop the run"],
  ['Log response', 'console.log(pm.response.json());'],
];

export default function ScriptEditor({ value, onChange, kind = 'test' }) {
  const snippets = kind === 'test' ? TEST_SNIPPETS : PRE_SNIPPETS;
  return (
    <div className="script-editor">
      <div className="script-code">
        <CodeEditor value={value} onChange={onChange} language="javascript"
          placeholder={kind === 'test' ? '// Runs after the response is received. Use pm.test(), pm.expect(), pm.response…' : '// Runs before the request is sent. Use pm.environment, pm.variables, pm.request…'} />
      </div>
      <div className="snippets">
        <div className="snippets-title">Snippets</div>
        {snippets.map(([label, code]) => (
          <button key={label} className="snippet" onClick={() => onChange((value ? value.replace(/\s*$/, '\n\n') : '') + code)}>{label}</button>
        ))}
        <a className="snippet-doc" onClick={() => window.getman.openExternal('https://learning.postman.com/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/overview/')}>pm API reference ↗</a>
      </div>
    </div>
  );
}
