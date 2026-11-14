const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const { Workspace } = require("./workspace.cjs");
const workspace = new Workspace();
const { RecoveryJournal } = require("./recovery.cjs");
let journal,
  allowClose = false;
const { createHash } = require("node:crypto");
const digest = (text) => createHash("sha256").update(text).digest("hex");
let win,
  currentPath = null,
  lastSaved = null;
const indexPath = path.join(__dirname, "../dist/index.html");
function verify(event) {
  if (
    event.sender !== win.webContents ||
    event.senderFrame !== win.webContents.mainFrame ||
    event.senderFrame.url !== pathToFileURL(indexPath).href
  )
    throw Error("Unauthorized sender");
}
function validate(text) {
  if (typeof text !== "string" || Buffer.byteLength(text) > 100 * 1024 * 1024)
    throw Error("文件内容过大或格式无效");
}
async function atomicWrite(file, text) {
  const temp = file + ".quil-" + process.pid + ".tmp";
  try {
    await fs.writeFile(temp, text, "utf8");
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
async function persistContext() {
  try {
    await atomicWrite(
      path.join(app.getPath("userData"), "document-context.json"),
      JSON.stringify({
        file: currentPath,
        root: workspace.root,
        hash: lastSaved,
      }),
    );
  } catch {
    /* File editing remains available if configuration storage fails. */
  }
}
async function restoreContext() {
  try {
    const saved = JSON.parse(
      await fs.readFile(
        path.join(app.getPath("userData"), "document-context.json"),
        "utf8",
      ),
    );
    if (typeof saved.root === "string") await workspace.choose(saved.root);
    if (typeof saved.file === "string") {
      const file = await fs.realpath(saved.file);
      if ((await fs.stat(file)).isFile()) {
        currentPath = file;
        lastSaved = typeof saved.hash === "string" ? saved.hash : null;
      }
    }
  } catch {
    /* Missing or moved documents can be opened again. */
  }
}
ipcMain.handle("recovery:read", async (event) => {
  verify(event);
  const record = await journal.read();
  if (record) {
    currentPath = record.file || null;
    lastSaved = record.hash || null;
    if (record.root) await workspace.choose(record.root).catch(() => {});
  }
  return record;
});
ipcMain.handle("recovery:write", async (event, record) => {
  verify(event);
  validate(record.text);
  if (typeof record.name !== "string") throw Error("Invalid draft");
  await journal.write({
    text: record.text,
    name: record.name,
    file: currentPath,
    root: workspace.root,
    hash: lastSaved,
  });
  return true;
});
ipcMain.handle("app:close-ready", async (event) => {
  verify(event);
  await journal.queue.catch(() => {});
  allowClose = true;
  win.close();
});
ipcMain.handle("document:reset", async (event) => {
  verify(event);
  await journal.clear();
  currentPath = null;
  lastSaved = null;
  await persistContext();
});
ipcMain.handle("document:open", async (event) => {
  verify(event);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [
      {
        name: "Markdown",
        extensions: ["md", "markdown", "mdown", "txt", "json"],
      },
    ],
  });
  if (canceled) return null;
  return readDocument(filePaths[0]);
});
async function readDocument(file) {
  if ((await fs.stat(file)).size > 100 * 1024 * 1024)
    throw Error("文件超过 100MB");
  const text = await fs.readFile(file, "utf8");
  currentPath = await fs.realpath(file);
  lastSaved = digest(text);
  await persistContext();
  return { text, name: path.basename(file) };
}
ipcMain.handle("workspace:choose", async (event) => {
  verify(event);
  const result = await dialog.showOpenDialog(win, {
    properties: ["openDirectory"],
  });
  if (result.canceled) return null;
  const tree = await workspace.choose(result.filePaths[0]);
  await persistContext();
  return tree;
});
ipcMain.handle("workspace:current", async (event) => {
  verify(event);
  return workspace.root
    ? { name: path.basename(workspace.root), entries: await workspace.list("") }
    : null;
});
ipcMain.handle("workspace:list", async (event, relative) => {
  verify(event);
  return workspace.list(relative);
});
ipcMain.handle("workspace:open", async (event, relative) => {
  verify(event);
  return readDocument(await workspace.document(relative));
});
ipcMain.handle("asset:read", async (event, src) => {
  verify(event);
  return workspace.image(src, currentPath);
});
ipcMain.handle("asset:import", async (event, data) => {
  verify(event);
  return workspace.importImage(data, currentPath);
});

ipcMain.handle("document:save", async (event, text, saveAs, suggestedName) => {
  verify(event);
  validate(text);
  let target = currentPath;
  if (!target || saveAs) {
    const result = await dialog.showSaveDialog(win, {
      defaultPath:
        target ||
        path.join(
          workspace.root || "",
          path.basename(
            typeof suggestedName === "string" ? suggestedName : "未命名.md",
          ),
        ),
      filters: [
        {
          name: "文档",
          extensions: [
            path
              .extname(
                typeof suggestedName === "string" ? suggestedName : "a.md",
              )
              .slice(1) || "md",
          ],
        },
      ],
    });
    if (result.canceled) return null;
    target = result.filePath;
  }
  if (target === currentPath && lastSaved !== null) {
    const disk = await fs.readFile(target, "utf8").catch(() => null);
    if (disk !== null && digest(disk) !== lastSaved) {
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        message: "文件已被其他程序修改",
        detail: "是否用当前编辑内容覆盖磁盘文件？",
        buttons: ["取消", "覆盖"],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1) return null;
    }
  }
  await atomicWrite(target, text);
  currentPath = target;
  lastSaved = digest(text);
  await persistContext();
  return { name: path.basename(target) };
});
ipcMain.handle("document:export", async (event, content, extension) => {
  verify(event);
  validate(content);
  if (!["md", "html"].includes(extension)) throw Error("不支持的格式");
  const result = await dialog.showSaveDialog(win, {
    defaultPath: "导出." + extension,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (result.canceled) return false;
  await atomicWrite(result.filePath, content);
  return true;
});
app.whenReady().then(async () => {
  journal = new RecoveryJournal(path.join(app.getPath("userData"), "recovery"));
  await restoreContext();
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 480,
    title: "Quil",
    icon: path.join(__dirname, "icon.png"),
    backgroundColor: "#f5f7f1",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.on("close", (event) => {
    if (!allowClose && !win.webContents.isCrashed()) {
      event.preventDefault();
      win.webContents.send("command", "flush-close");
    }
  });
  win.loadFile(indexPath);
  const command = (name) => () => win.webContents.send("command", name);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin"
        ? [
            {
              label: "Quil",
              submenu: [
                { role: "about" },
                { type: "separator" },
                { role: "quit" },
              ],
            },
          ]
        : []),
      {
        label: "文件",
        submenu: [
          { label: "新建", click: command("new") },
          { label: "打开…", click: command("open") },
          { label: "保存", click: command("save") },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      {
        label: "编辑",
        submenu: [
          { label: "撤销", click: command("undo") },
          { label: "重做", click: command("redo") },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "视图",
        submenu: [
          {
            label: "专注 → 分屏 → 源码（Cmd/Ctrl+Shift+P）",
            click: command("cycle"),
          },
          { role: "togglefullscreen" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "resetZoom" },
        ],
      },
    ]),
  );
});
app.on("window-all-closed", () => app.quit());
