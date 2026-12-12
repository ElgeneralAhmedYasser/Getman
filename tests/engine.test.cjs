// Engine tests: run with `npm test` (plain Node, no Electron needed).
const httpServer = require('http');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');
const engine = require('../electron/http.cjs');
const { runScript } = require('../electron/scripts.cjs');
const wsClient = require('../electron/ws.cjs');

const server = httpServer.createServer((req, res) => {
  let chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString();
    if (req.url === '/redirect') { res.writeHead(302, { location: '/echo' }); return res.end(); }
    if (req.url === '/login') { res.writeHead(200, { 'set-cookie': 'session=abc123; Path=/; HttpOnly', 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
    if (req.url === '/slow') { setTimeout(() => res.end('late'), 2000); return; }
    if (req.url === '/gzip') { res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }); return res.end(require('zlib').gzipSync('compressed hello')); }
    if (req.url === '/png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2])); }
    res.writeHead(201, { 'content-type': 'application/json', 'x-test': 'yes' });
    res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body }));
  });
});

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); } catch (e) { console.error('  ✘', name, '\n   ', e.stack); process.exitCode = 1; }
}

server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  console.log('Getman engine tests');

  await t('GET with headers and query', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/echo?a=1`, headers: [{ key: 'X-Key', value: 'k1' }, { key: 'X-Off', value: 'no', enabled: false }] });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.status, 201);
    const j = JSON.parse(r.bodyText);
    assert.strictEqual(j.url, '/echo?a=1');
    assert.strictEqual(j.headers['x-key'], 'k1');
    assert.strictEqual(j.headers['x-off'], undefined);
    assert.ok(r.time >= 0 && r.size.body > 0);
  });

  await t('POST JSON body sets content-type', async () => {
    const r = await engine.send({ method: 'POST', url: `${base}/echo`, body: { mode: 'raw', rawLanguage: 'json', raw: '{"x":1}' } });
    const j = JSON.parse(r.bodyText);
    assert.strictEqual(j.headers['content-type'], 'application/json');
    assert.strictEqual(j.body, '{"x":1}');
  });

  await t('urlencoded body', async () => {
    const r = await engine.send({ method: 'POST', url: `${base}/echo`, body: { mode: 'urlencoded', urlencoded: [{ key: 'a', value: '1 2' }, { key: 'b', value: 'x' }] } });
    assert.strictEqual(JSON.parse(r.bodyText).body, 'a=1+2&b=x');
  });

  await t('multipart form-data with file', async () => {
    const f = path.join(os.tmpdir(), 'getman-test.txt');
    fs.writeFileSync(f, 'file-contents');
    const r = await engine.send({ method: 'POST', url: `${base}/echo`, body: { mode: 'formdata', formdata: [{ key: 'name', value: 'ahmed' }, { key: 'doc', type: 'file', src: f }] } });
    const j = JSON.parse(r.bodyText);
    assert.match(j.headers['content-type'], /multipart\/form-data; boundary=/);
    assert.match(j.body, /file-contents/);
    assert.match(j.body, /filename="getman-test.txt"/);
  });

  await t('GraphQL body', async () => {
    const r = await engine.send({ method: 'POST', url: `${base}/echo`, body: { mode: 'graphql', graphql: { query: '{ me { id } }', variables: '{"a":1}' } } });
    assert.deepStrictEqual(JSON.parse(JSON.parse(r.bodyText).body), { query: '{ me { id } }', variables: { a: 1 } });
  });

  await t('redirects follow / manual', async () => {
    const r1 = await engine.send({ method: 'GET', url: `${base}/redirect` });
    assert.strictEqual(r1.status, 201);
    assert.ok(r1.redirected);
    const r2 = await engine.send({ method: 'GET', url: `${base}/redirect`, settings: { followRedirects: false } });
    assert.strictEqual(r2.status, 302);
  });

  await t('cookie jar stores and resends cookies', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/login` });
    assert.strictEqual(r.cookies[0].key, 'session');
    const r2 = await engine.send({ method: 'GET', url: `${base}/echo` });
    assert.strictEqual(JSON.parse(r2.bodyText).headers.cookie, 'session=abc123');
    assert.strictEqual((await engine.listCookies()).length, 1);
  });

  await t('only Postman-like default headers are sent', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/echo` });
    const h = JSON.parse(r.bodyText).headers;
    assert.strictEqual(h['sec-fetch-mode'], undefined);
    assert.strictEqual(h['accept-language'], undefined);
    assert.strictEqual(h['user-agent'], 'Getman/1.0');
    assert.ok(r.request.headers.some((x) => x.key === 'accept-encoding'));
  });

  await t('gzip response is decompressed', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/gzip` });
    assert.strictEqual(r.bodyText, 'compressed hello');
  });

  await t('binary response is base64', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/png` });
    assert.ok(r.isBinary);
    assert.ok(r.bodyBase64.length > 0);
  });

  await t('timeout and cancel', async () => {
    const r = await engine.send({ method: 'GET', url: `${base}/slow`, settings: { timeout: 300 } });
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /timed out/);
    const p = engine.send({ id: 'c1', method: 'GET', url: `${base}/slow` });
    setTimeout(() => engine.cancel('c1'), 100);
    const r2 = await p;
    assert.match(r2.error, /cancelled/);
  });

  await t('connection error reported', async () => {
    const r = await engine.send({ method: 'GET', url: 'http://127.0.0.1:1/' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.length > 0);
  });

  const resp = await engine.send({ method: 'GET', url: `${base}/echo` });

  await t('test script: pm.test / expect / response helpers', async () => {
    const out = await runScript({
      event: 'test', response: resp,
      code: `
        pm.test('status 201', () => pm.response.to.have.status(201));
        pm.test('has header', () => pm.response.to.have.header('x-test', 'yes'));
        pm.test('json', () => { const j = pm.response.json(); pm.expect(j.method).to.eql('GET'); });
        pm.test('success', () => { pm.response.to.be.success; });
        pm.test('should fail', () => pm.expect(1).to.equal(2));
        pm.test('time', () => pm.expect(pm.response.responseTime).to.be.below(10000));
        tests['legacy'] = responseCode.code === 201;
        console.log('hello', {a:1});
      `,
    });
    assert.strictEqual(out.error, null);
    const byName = Object.fromEntries(out.tests.map((x) => [x.name, x.passed]));
    assert.deepStrictEqual(byName, { 'status 201': true, 'has header': true, json: true, success: true, 'should fail': false, time: true, legacy: true });
    assert.strictEqual(out.console[0].args[0], 'hello');
  });

  await t('pre-request script: variables and request mutation', async () => {
    const out = await runScript({
      event: 'prerequest',
      variables: { environment: { host: 'h' }, globals: { g: '1' }, collection: { c: 'x' }, data: { d: 'row' } },
      request: { method: 'GET', url: 'http://{{host}}/x', headers: [] },
      code: `
        pm.environment.set('token', 'abc');
        pm.globals.set('n', 5);
        pm.collectionVariables.set('obj', {a:1});
        pm.variables.set('local', 'L');
        pm.request.headers.add({key:'X-Sig', value: pm.variables.get('d') + pm.variables.get('g')});
        pm.execution.setNextRequest('Next');
      `,
    });
    assert.strictEqual(out.error, null);
    assert.strictEqual(out.variables.environment.token, 'abc');
    assert.strictEqual(out.variables.globals.n, '5');
    assert.strictEqual(out.variables.collection.obj, '{"a":1}');
    assert.strictEqual(out.variables.local.local, 'L');
    assert.strictEqual(out.request.headers[0].value, 'row1');
    assert.strictEqual(out.nextRequest, 'Next');
  });

  await t('pm.sendRequest (promise + callback) and async tests', async () => {
    const out = await runScript({
      event: 'prerequest', variables: { environment: { base } },
      code: `
        const r = await pm.sendRequest({ url: '{{base}}/echo', method: 'POST', header: {'X-A':'1'}, body: { mode:'raw', raw:'hi' } });
        pm.environment.set('fromPromise', r.json().body);
        pm.sendRequest('{{base}}/echo', (err, res) => { pm.environment.set('fromCb', String(res.code)); });
        pm.test('async test', async () => { const x = await pm.sendRequest('{{base}}/echo'); pm.expect(x.code).to.equal(201); });
      `,
    });
    assert.strictEqual(out.error, null, out.error);
    assert.strictEqual(out.variables.environment.fromPromise, 'hi');
    assert.strictEqual(out.variables.environment.fromCb, '201');
    assert.deepStrictEqual(out.tests.map((x) => x.passed), [true]);
  });

  await t('script syntax error and infinite loop are contained', async () => {
    const a = await runScript({ event: 'test', code: 'this is not js' });
    assert.ok(a.error);
    const b = await runScript({ event: 'test', code: 'while(true){}' });
    assert.match(b.error, /timed out/i);
  });

  await t('WebSocket connect / send / echo / close', async () => {
    const wss = new WebSocketServer({ port: 0 });
    wss.on('connection', (s) => s.on('message', (m) => s.send('echo:' + m)));
    await new Promise((r) => wss.on('listening', r));
    const events = [];
    await new Promise((resolve, reject) => {
      wsClient.connect({ id: 'w1', url: `ws://127.0.0.1:${wss.address().port}` }, (e) => {
        events.push(e);
        if (e.type === 'open') wsClient.send({ id: 'w1', data: 'ping' });
        if (e.type === 'message') wsClient.close({ id: 'w1' });
        if (e.type === 'close') resolve();
        if (e.type === 'error') reject(new Error(e.data));
      });
    });
    assert.ok(events.some((e) => e.type === 'message' && e.data === 'echo:ping'));
    wss.close();
  });

  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  server.close();
  setTimeout(() => process.exit(), 100);
});
