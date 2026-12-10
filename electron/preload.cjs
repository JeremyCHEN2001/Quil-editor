const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quil", {
  readRecovery: () => ipcRenderer.invoke("recovery:read"),
  writeRecovery: (record) => ipcRenderer.invoke("recovery:write", record),
  closeReady: () => ipcRenderer.invoke("app:close-ready"),
  confirmClose: () => ipcRenderer.invoke("app:confirm-close"),
  about: () => ipcRenderer.invoke("app:about"),
  setNavigationVisible: (visible) =>
    ipcRenderer.invoke("view:navigation", visible),
  currentWorkspace: () => ipcRenderer.invoke("workspace:current"),
  chooseWorkspace: () => ipcRenderer.invoke("workspace:choose"),
  listDirectory: (path) => ipcRenderer.invoke("workspace:list", path),
  scanWorkspace: (request) => ipcRenderer.invoke("workspace:scan", request),
  cancelWorkspaceScan: () => ipcRenderer.invoke("workspace:cancel-scan"),
  openWorkspaceFile: (path) => ipcRenderer.invoke("workspace:open", path),
  readStylesheet: (src, id) => ipcRenderer.invoke("asset:stylesheet", src, id),
  readImage: (src) => ipcRenderer.invoke("asset:read", src),
  importImage: (data) => ipcRenderer.invoke("asset:import", data),
  importImages: (data, id) =>
    ipcRenderer.invoke("asset:import-batch", data, id),
  finishImages: (token, keep) =>
    ipcRenderer.invoke("asset:finish-batch", token, keep),
  diskState: (id) => ipcRenderer.invoke("document:disk-state", id),
  adoptDisk: (id, hash) => ipcRenderer.invoke("document:adopt-disk", id, hash),
  reset: () => ipcRenderer.invoke("document:reset"),
  open: (encoding) => ipcRenderer.invoke("document:open", encoding),
  activate: (id) => ipcRenderer.invoke("document:activate", id),
  confirmReplace: () => ipcRenderer.invoke("document:confirm-replace"),
  save: (text, saveAs, name, id, resources) =>
    ipcRenderer.invoke("document:save", text, saveAs, name, id, resources),
  exportFile: (content, extension) =>
    ipcRenderer.invoke("document:export", content, extension),
  onCommand: (callback) => {
    ipcRenderer.on("command", (_event, command) => callback(command));
    ipcRenderer.send("app:ready");
  },
});
