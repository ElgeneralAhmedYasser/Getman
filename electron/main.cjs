const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('./http.cjs');
const { runScript } = require('./scripts.cjs');
const wsClient = require('./ws.cjs');
const { createStore } = require('./store.cjs');

let win;
let store;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'Getman',
    backgroundColor: '#1e1f22',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Open external links in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:') && !url.startsWith(process.env.VITE_DEV_SERVER_URL || '#')) e.preventDefault(); });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [isMac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function persistCookies() {
  const c = http.serializeCookies();
  if (c) store.saveCookies(c);
}

app.whenReady().then(() => {
  store = createStore(app.getPath('userData'));
  http.loadCookies(store.loadCookies());
  buildMenu();

  ipcMain.handle('store:load', () => store.load());
  ipcMain.handle('store:save', (_e, data) => { store.save(data); return true; });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataFile: store.file, platform: process.platform }));

  ipcMain.handle('http:send', async (_e, req) => { const r = await http.send(req); persistCookies(); return r; });
  ipcMain.handle('http:cancel', (_e, id) => http.cancel(id));
  ipcMain.handle('script:run', async (_e, payload) => { const r = await runScript(payload); persistCookies(); return r; });

  ipcMain.handle('cookies:list', () => http.listCookies());
  ipcMain.handle('cookies:clear', async (_e, domain) => { await http.clearCookies(domain); persistCookies(); return true; });
  ipcMain.handle('cookies:delete', async (_e, c) => { await http.deleteCookie(c); persistCookies(); return true; });
  ipcMain.handle('cookies:add', async (_e, c) => { await http.addCookie(c); persistCookies(); return true; });

  ipcMain.handle('ws:connect', (e, opts) => wsClient.connect(opts, (evt) => { if (!e.sender.isDestroyed()) e.sender.send('ws:event', evt); }));
  ipcMain.handle('ws:send', (_e, opts) => wsClient.send(opts));
  ipcMain.handle('ws:close', (_e, opts) => wsClient.close(opts));

  ipcMain.handle('dialog:pickFile', async (_e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: opts.filters });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    return { path: p, name: path.basename(p), size: fs.statSync(p).size };
  });
  ipcMain.handle('dialog:openText', async (_e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', ...(opts.multi ? ['multiSelections'] : [])], filters: opts.filters });
    if (r.canceled) return null;
    return r.filePaths.map((p) => ({ path: p, name: path.basename(p), content: fs.readFileSync(p, 'utf8') }));
  });
  ipcMain.handle('dialog:saveText', async (_e, { defaultPath, content, filters }) => {
    const r = await dialog.showSaveDialog(win, { defaultPath, filters });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, content, 'utf8');
    return r.filePath;
  });
  ipcMain.handle('dialog:saveBase64', async (_e, { defaultPath, base64 }) => {
    const r = await dialog.showSaveDialog(win, { defaultPath });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
    return r.filePath;
  });
  ipcMain.handle('shell:openExternal', (_e, url) => { if (/^https?:/.test(url)) shell.openExternal(url); });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  wsClient.closeAll();
  persistCookies();
  if (process.platform !== 'darwin') app.quit();
});
