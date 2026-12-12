// Simple JSON persistence in the OS user-data folder.
const fs = require('fs');
const path = require('path');

function createStore(dir) {
  const file = path.join(dir, 'getman-data.json');
  const cookieFile = path.join(dir, 'getman-cookies.json');
  const readJSON = (f, fallback) => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; }
  };
  const writeJSON = (f, data) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, f);
  };
  return {
    file,
    load: () => readJSON(file, null),
    save: (data) => {
      if (fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch { /* ignore */ } }
      writeJSON(file, data);
    },
    loadCookies: () => readJSON(cookieFile, null),
    saveCookies: (data) => writeJSON(cookieFile, data),
  };
}

module.exports = { createStore };
