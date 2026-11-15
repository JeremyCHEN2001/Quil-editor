const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quil", {
  readRecovery: () => ipcRenderer.invoke("recovery:read"),
  writeRecovery: (record) => ipcRenderer.invoke("recovery:write", record),
  closeReady: () => ipcRenderer.invoke("app:close-ready"),
  currentWorkspace: () => ipcRenderer.invoke("workspace:current"),
  chooseWorkspace: () => ipcRenderer.invoke("workspace:choose"),
  listDirectory: (path) => ipcRenderer.invoke("workspace:list", path),
  openWorkspaceFile: (path) => ipcRenderer.invoke("workspace:open", path),
  readImage: (src) => ipcRenderer.invoke("asset:read", src),
  importImage: (data) => ipcRenderer.invoke("asset:import", data),
  importImages: (data, id) =>
    ipcRenderer.invoke("asset:import-batch", data, id),
  finishImages: (token, keep) =>
    ipcRenderer.invoke("asset:finish-batch", token, keep),
  reset: () => ipcRenderer.invoke("document:reset"),
  open: (encoding) => ipcRenderer.invoke("document:open", encoding),
  activate: (id) => ipcRenderer.invoke("document:activate", id),
  confirmReplace: () => ipcRenderer.invoke("document:confirm-replace"),
  save: (text, saveAs, name, id, resources) =>
    ipcRenderer.invoke("document:save", text, saveAs, name, id, resources),
  exportFile: (content, extension) =>
    ipcRenderer.invoke("document:export", content, extension),
  onCommand: (callback) =>
    ipcRenderer.on("command", (_event, command) => callback(command)),
});
