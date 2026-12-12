const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('getman', {
  isElectron: true,
  load: invoke('store:load'),
  save: invoke('store:save'),
  appInfo: invoke('app:info'),
  send: invoke('http:send'),
  cancel: invoke('http:cancel'),
  runScript: invoke('script:run'),
  cookies: {
    list: invoke('cookies:list'),
    clear: invoke('cookies:clear'),
    remove: invoke('cookies:delete'),
    add: invoke('cookies:add'),
  },
  ws: {
    connect: invoke('ws:connect'),
    send: invoke('ws:send'),
    close: invoke('ws:close'),
    onEvent: (cb) => {
      const h = (_e, evt) => cb(evt);
      ipcRenderer.on('ws:event', h);
      return () => ipcRenderer.removeListener('ws:event', h);
    },
  },
  pickFile: invoke('dialog:pickFile'),
  openText: invoke('dialog:openText'),
  saveText: invoke('dialog:saveText'),
  saveBase64: invoke('dialog:saveBase64'),
  openExternal: invoke('shell:openExternal'),
});
