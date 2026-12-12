// Code snippet generators. Input is a resolved request from buildFinalRequest().
const RAW_CT = { json: 'application/json', xml: 'application/xml', html: 'text/html', text: 'text/plain', javascript: 'application/javascript' };
const en = (l) => (l || []).filter((x) => x.enabled !== false && x.key);

function normalize(req) {
  const headers = [...(req.headers || [])];
  const has = (k) => headers.some((h) => h.key.toLowerCase() === k);
  const b = req.body || { mode: 'none' };
  let body = null; // { kind:'text', text } | { kind:'form', fields } | { kind:'file', path }
  switch (b.mode) {
    case 'raw': if (!has('content-type')) headers.push({ key: 'Content-Type', value: RAW_CT[b.rawLanguage] || 'text/plain' }); body = { kind: 'text', text: b.raw || '' }; break;
    case 'urlencoded': if (!has('content-type')) headers.push({ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }); body = { kind: 'text', text: new URLSearchParams(en(b.urlencoded).map((r) => [r.key, r.value])).toString(), fields: en(b.urlencoded) }; break;
    case 'formdata': body = { kind: 'form', fields: en(b.formdata) }; break;
    case 'binary': if (!has('content-type')) headers.push({ key: 'Content-Type', value: 'application/octet-stream' }); body = { kind: 'file', path: b.binaryPath }; break;
    case 'graphql': {
      let vars = {}; try { vars = JSON.parse(b.graphql?.variables || '{}'); } catch { /* ignore */ }
      if (!has('content-type')) headers.push({ key: 'Content-Type', value: 'application/json' });
      body = { kind: 'text', text: JSON.stringify({ query: b.graphql?.query || '', variables: vars }) }; break;
    }
    default: break;
  }
  return { method: req.method, url: req.url, headers, body };
}

const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const dq = (s) => JSON.stringify(String(s));

const gens = {
  'cURL': (r) => {
    const lines = [`curl --location --request ${r.method} ${sq(r.url)}`];
    for (const h of r.headers) lines.push(`--header ${sq(`${h.key}: ${h.value}`)}`);
    if (r.body?.kind === 'text') lines.push(`--data-raw ${sq(r.body.text)}`);
    if (r.body?.kind === 'form') for (const f of r.body.fields) lines.push(`--form ${sq(f.type === 'file' ? `${f.key}=@"${f.src}"` : `${f.key}=${f.value}`)}`);
    if (r.body?.kind === 'file') lines.push(`--data-binary ${sq('@' + r.body.path)}`);
    return lines.join(' \\\n');
  },
  'PowerShell': (r) => {
    const out = ['$headers = New-Object "System.Collections.Generic.Dictionary[[String],[String]]"'];
    for (const h of r.headers) out.push(`$headers.Add(${dq(h.key)}, ${dq(h.value)})`);
    let bodyArg = '';
    if (r.body?.kind === 'text') { out.push(`$body = @'\n${r.body.text}\n'@`); bodyArg = ' -Body $body'; }
    if (r.body?.kind === 'form') { out.push('$form = @{'); for (const f of r.body.fields) out.push(`  ${dq(f.key)} = ${f.type === 'file' ? `Get-Item -Path ${dq(f.src)}` : dq(f.value)}`); out.push('}'); bodyArg = ' -Form $form'; }
    if (r.body?.kind === 'file') bodyArg = ` -InFile ${dq(r.body.path)}`;
    out.push(`$response = Invoke-RestMethod ${dq(r.url)} -Method '${r.method}' -Headers $headers${bodyArg}`);
    out.push('$response | ConvertTo-Json -Depth 10');
    return out.join('\n');
  },
  'JavaScript - Fetch': (r) => {
    const out = ['const myHeaders = new Headers();'];
    for (const h of r.headers) out.push(`myHeaders.append(${dq(h.key)}, ${dq(h.value)});`);
    let bodyLine = '';
    if (r.body?.kind === 'text') { out.push('', `const body = ${dq(r.body.text)};`); bodyLine = '\n  body,'; }
    if (r.body?.kind === 'form') { out.push('', 'const formdata = new FormData();'); for (const f of r.body.fields) out.push(f.type === 'file' ? `formdata.append(${dq(f.key)}, fileInput.files[0], ${dq((f.src || '').split(/[\\/]/).pop())});` : `formdata.append(${dq(f.key)}, ${dq(f.value)});`); bodyLine = '\n  body: formdata,'; }
    out.push('', `const requestOptions = {\n  method: ${dq(r.method)},\n  headers: myHeaders,${bodyLine}\n  redirect: "follow"\n};`, '', `fetch(${dq(r.url)}, requestOptions)\n  .then((response) => response.text())\n  .then((result) => console.log(result))\n  .catch((error) => console.error(error));`);
    return out.join('\n');
  },
  'NodeJs - Axios': (r) => {
    const out = ["const axios = require('axios');"];
    let dataLine = '';
    if (r.body?.kind === 'text') { out.push(`let data = ${dq(r.body.text)};`); dataLine = ',\n  data'; }
    if (r.body?.kind === 'form') {
      out.unshift("const FormData = require('form-data');", "const fs = require('fs');");
      out.push('let data = new FormData();');
      for (const f of r.body.fields) out.push(f.type === 'file' ? `data.append(${dq(f.key)}, fs.createReadStream(${dq(f.src)}));` : `data.append(${dq(f.key)}, ${dq(f.value)});`);
      dataLine = ',\n  data';
    }
    const hdr = r.headers.map((h) => `    ${dq(h.key)}: ${dq(h.value)}`);
    if (r.body?.kind === 'form') hdr.push('    ...data.getHeaders()');
    out.push('', `let config = {\n  method: ${dq(r.method.toLowerCase())},\n  maxBodyLength: Infinity,\n  url: ${dq(r.url)},\n  headers: {\n${hdr.join(',\n')}\n  }${dataLine}\n};`, '', 'axios.request(config)\n  .then((response) => console.log(JSON.stringify(response.data)))\n  .catch((error) => console.log(error));');
    return out.join('\n');
  },
  'Python - Requests': (r) => {
    const out = ['import requests', '', `url = ${dq(r.url)}`, ''];
    const py = (s) => JSON.stringify(String(s));
    let extra = '';
    if (r.body?.kind === 'text') { out.push(`payload = ${py(r.body.text)}`); extra = ', data=payload'; }
    if (r.body?.kind === 'form') {
      const t = r.body.fields.filter((f) => f.type !== 'file'); const fl = r.body.fields.filter((f) => f.type === 'file');
      out.push(`payload = {${t.map((f) => `${py(f.key)}: ${py(f.value)}`).join(', ')}}`);
      out.push(`files = [${fl.map((f) => `(${py(f.key)}, open(${py(f.src)}, 'rb'))`).join(', ')}]`);
      extra = ', data=payload, files=files';
    }
    if (r.body?.kind === 'file') { out.push(`payload = open(${py(r.body.path)}, 'rb').read()`); extra = ', data=payload'; }
    out.push(`headers = {\n${r.headers.map((h) => `  ${py(h.key)}: ${py(h.value)}`).join(',\n')}\n}`, '');
    out.push(`response = requests.request(${py(r.method)}, url, headers=headers${extra})`, '', 'print(response.status_code)', 'print(response.text)');
    return out.join('\n');
  },
  'C# - HttpClient': (r) => {
    const out = ['var client = new HttpClient();', `var request = new HttpRequestMessage(HttpMethod.${r.method[0] + r.method.slice(1).toLowerCase()}, ${dq(r.url)});`];
    const ct = r.headers.find((h) => h.key.toLowerCase() === 'content-type');
    for (const h of r.headers) if (h !== ct) out.push(`request.Headers.Add(${dq(h.key)}, ${dq(h.value)});`);
    if (r.body?.kind === 'text') out.push(`var content = new StringContent(${dq(r.body.text)}, null, ${dq((ct?.value || 'text/plain').split(';')[0])});`, 'request.Content = content;');
    if (r.body?.kind === 'form') {
      out.push('var content = new MultipartFormDataContent();');
      for (const f of r.body.fields) out.push(f.type === 'file' ? `content.Add(new StreamContent(File.OpenRead(${dq(f.src)})), ${dq(f.key)}, ${dq((f.src || '').split(/[\\/]/).pop())});` : `content.Add(new StringContent(${dq(f.value)}), ${dq(f.key)});`);
      out.push('request.Content = content;');
    }
    out.push('var response = await client.SendAsync(request);', 'response.EnsureSuccessStatusCode();', 'Console.WriteLine(await response.Content.ReadAsStringAsync());');
    return out.join('\n');
  },
  'Go - Native': (r) => {
    const hasBody = r.body?.kind === 'text';
    return `package main

import (
  "fmt"
  "io"
  "net/http"${hasBody ? '\n  "strings"' : ''}
)

func main() {
  url := ${dq(r.url)}
  method := ${dq(r.method)}
${hasBody ? `  payload := strings.NewReader(${'`' + r.body.text.replace(/`/g, '` + "`" + `') + '`'})\n` : ''}
  client := &http.Client{}
  req, err := http.NewRequest(method, url, ${hasBody ? 'payload' : 'nil'})
  if err != nil {
    fmt.Println(err)
    return
  }
${r.headers.map((h) => `  req.Header.Add(${dq(h.key)}, ${dq(h.value)})`).join('\n')}

  res, err := client.Do(req)
  if err != nil {
    fmt.Println(err)
    return
  }
  defer res.Body.Close()

  body, err := io.ReadAll(res.Body)
  if err != nil {
    fmt.Println(err)
    return
  }
  fmt.Println(string(body))
}`;
  },
  'PHP - cURL': (r) => {
    const ph = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
    const opts = [`CURLOPT_URL => ${ph(r.url)}`, 'CURLOPT_RETURNTRANSFER => true', 'CURLOPT_FOLLOWLOCATION => true', `CURLOPT_CUSTOMREQUEST => ${ph(r.method)}`];
    if (r.body?.kind === 'text') opts.push(`CURLOPT_POSTFIELDS => ${ph(r.body.text)}`);
    if (r.body?.kind === 'form') opts.push(`CURLOPT_POSTFIELDS => array(${r.body.fields.map((f) => `${ph(f.key)} => ${f.type === 'file' ? `new CURLFILE(${ph(f.src)})` : ph(f.value)}`).join(', ')})`);
    opts.push(`CURLOPT_HTTPHEADER => array(\n    ${r.headers.map((h) => ph(`${h.key}: ${h.value}`)).join(',\n    ')}\n  )`);
    return `<?php\n$curl = curl_init();\n\ncurl_setopt_array($curl, array(\n  ${opts.join(',\n  ')}\n));\n\n$response = curl_exec($curl);\ncurl_close($curl);\necho $response;`;
  },
};

export const CODEGEN_LANGS = Object.keys(gens);
export function generateCode(lang, finalRequest) {
  return gens[lang](normalize(finalRequest));
}
