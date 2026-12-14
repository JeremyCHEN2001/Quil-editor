const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
} = require("electron");
const path = require("node:path");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const { Workspace } = require("./workspace.cjs");
const { scanWorkspace } = require("./workspace-search.cjs");
let workspaceScan;
const { copyRelativeResources, cleanupFiles } = require("./asset-transfer.cjs");
const workspace = new Workspace();
const { RecoveryJournal } = require("./recovery.cjs");
let resetting = false,
  nativeSaving = false;
let journal,
  allowClose = false;
const { createHash, randomUUID } = require("node:crypto");
const digest = (text) => createHash("sha256").update(text).digest("hex");
const { decode, encode, defaultFormat } = require("./text-file.cjs");
let format = defaultFormat,
  baseline = null,
  pendingDocument = null,
  sessionId = randomUUID();
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
let rendererReady = false;
ipcMain.on("app:ready", (event) => {
  verify(event);
  rendererReady = true;
});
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
async function fileDigest(file) {
  try {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
async function atomicWrite(file, text, check = async () => {}) {
  const temp = file + ".quil-" + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, text, {
      flag: "wx",
      mode:
        (
          await fs.stat(file).catch((e) => {
            if (e.code !== "ENOENT") throw e;
          })
        )?.mode ?? 0o600,
    });
    await check();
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
function handle(channel, callback) {
  ipcMain.handle(channel, (event, ...args) => {
    verify(event);
    return callback(...args);
  });
}
handle("recovery:read", async () => {
  const record = await journal.recover(async (fallback, backup) => {
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      message: fallback
        ? "部分恢复日志无法读取，有一份可用备份。"
        : "无法读取原来的草稿。",
      detail: "可以重试，或保留整个原日志目录后继续。保留位置：" + backup,
      buttons: [
        "重试",
        fallback ? "保留日志并使用备份" : "保留日志并新建草稿",
        "退出",
      ],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 2) {
      allowClose = true;
      win.close();
      throw Error("已取消恢复");
    }
    return response === 0 ? "retry" : "preserve";
  });
  if (record) {
    currentPath = record.file || null;
    lastSaved = record.hash || null;
    format = record.format || defaultFormat;
    baseline = record.baseline || null;
    if (record.root) await workspace.choose(record.root).catch(() => {});
  }
  if (!record) return null;
  let dirty = record.dirty;
  if (typeof dirty !== "boolean") {
    const disk = currentPath
      ? await fs.readFile(currentPath).catch(() => null)
      : null;
    try {
      dirty = !disk || decode(disk).text !== record.text;
    } catch {
      dirty = true;
    }
    if (disk && !record.format) {
      try {
        const decoded = decode(disk);
        format = decoded.format;
        baseline = digest(decoded.text);
        if (digest(decoded.text) === lastSaved) lastSaved = digest(disk);
      } catch {}
    }
  }
  return { ...record, dirty, format, sessionId };
});
handle("recovery:write", async (record) => {
  if (resetting || record.sessionId !== sessionId) return false;
  validate(record.text);
  if (typeof record.name !== "string") throw Error("Invalid draft");
  await journal.write({
    text: record.text,
    name: record.name,
    dirty: record.dirty === true,
    format,
    baseline,
    file: currentPath,
    root: workspace.root,
    hash: lastSaved,
  });
  return true;
});
handle("app:close-ready", async () => {
  await journal.queue.catch(() => {});
  allowClose = true;
  win.close();
});
handle("app:confirm-close", async () => {
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: "恢复日志无法写入，当前有未保存的修改",
    buttons: ["保存并退出", "另存并退出", "放弃并退出", "取消"],
    defaultId: 0,
    cancelId: 3,
  });
  return response;
});
handle("app:about", async () => {
  const build = await fs
    .readFile(path.join(__dirname, "../dist/build-info.json"), "utf8")
    .then(JSON.parse)
    .catch(() => ({}));
  await dialog.showMessageBox(win, {
    title: "关于 Quil",
    message: `Quil ${app.getVersion()}`,
    detail: `构建渠道：${build.channel || "开发环境"}\n提交：${build.commit || "未知"}`,
  });
});
handle("document:reset", async () => {
  if (nativeSaving) throw Error("正在保存");
  resetting = true;
  try {
    await journal.clear();
  } finally {
    resetting = false;
  }
  currentPath = null;
  lastSaved = baseline = null;
  pendingDocument = null;
  format = defaultFormat;
  sessionId = randomUUID();
  await persistContext();
  return sessionId;
});
handle("document:open", async (encoding) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [
      {
        name: "Markdown / TXT / JSON / HTML",
        extensions: ["md", "markdown", "mdown", "txt", "json", "html", "htm"],
      },
    ],
  });
  if (canceled) return null;
  return readDocument(filePaths[0], encoding);
});
async function readDocument(file, encoding) {
  const selected = await fs.realpath(file);
  const stat = await fs.stat(selected);
  if (!stat.isFile() || stat.size > 100 * 1024 * 1024)
    throw Error("请选择不超过 100 MB 的普通文件。");
  const bytes = await fs.readFile(selected);
  if (bytes.length > 100 * 1024 * 1024) throw Error("文件超过 100 MB");
  const decoded = decode(bytes, encoding === "GB18030" ? encoding : undefined);
  pendingDocument = {
    id: randomUUID(),
    selected,
    hash: digest(bytes),
    baseline: digest(decoded.text),
    format: decoded.format,
  };
  return {
    text: decoded.text,
    name: path.basename(file),
    format: decoded.format,
    sessionId: pendingDocument.id,
    version: pendingDocument.baseline,
  };
}
handle("document:activate", (id) => {
  if (nativeSaving || resetting) throw Error("另一个文件操作正在进行");
  if (pendingDocument?.id !== id) throw Error("打开请求已过期");
  ({
    selected: currentPath,
    hash: lastSaved,
    baseline,
    format,
    id: sessionId,
  } = pendingDocument);
  pendingDocument = null;
});
// A focus check never advances the save baseline until the renderer adopts the snapshot.
let observedDisk;
handle("document:disk-state", async (id) => {
  const file = currentPath,
    previous = lastSaved;
  if (!file || id !== sessionId || !previous || nativeSaving || resetting)
    return null;
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 100 * 1024 * 1024)
      throw Error("请选择不超过 100 MB 的普通文件。");
    if ((await fileDigest(file)) === previous) return null;
    const bytes = Buffer.alloc(stat.size);
    const handle = await fs.open(file, "r");
    try {
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await fs.lstat(file);
      if (
        offset !== stat.size ||
        after.dev !== stat.dev ||
        after.ino !== stat.ino ||
        after.size !== stat.size ||
        after.mtimeMs !== stat.mtimeMs ||
        after.ctimeMs !== stat.ctimeMs
      )
        throw Error("文件正在变化，请稍后切回窗口重试。");
    } finally {
      await handle.close();
    }
    const hash = digest(bytes);
    if (
      id !== sessionId ||
      currentPath !== file ||
      previous !== lastSaved ||
      hash === previous
    )
      return null;
    const decoded = decode(
      bytes,
      format.encoding === "GB18030" ? format.encoding : undefined,
    );
    observedDisk = {
      id,
      file,
      previous,
      hash,
      format: decoded.format,
      baseline: digest(decoded.text),
    };
    return { kind: "changed", hash, ...decoded };
  } catch (error) {
    return error.code === "ENOENT"
      ? { kind: "missing" }
      : { kind: "unreadable", message: String(error.message) };
  }
});
handle("document:adopt-disk", (id, hash) => {
  const record = observedDisk;
  if (
    !record ||
    id !== sessionId ||
    record.id !== id ||
    record.file !== currentPath ||
    record.previous !== lastSaved ||
    record.hash !== hash ||
    nativeSaving ||
    resetting
  )
    return false;
  lastSaved = hash;
  baseline = record.baseline;
  format = record.format;
  observedDisk = undefined;
  return true;
});
handle("document:confirm-replace", async () => {
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: "当前文档有未保存的修改",
    detail: "请选择如何处理当前修改。",
    buttons: ["保存", "放弃", "取消"],
    defaultId: 0,
    cancelId: 2,
  });
  return response;
});
handle("workspace:choose", async () => {
  const result = await dialog.showOpenDialog(win, {
    properties: ["openDirectory"],
  });
  if (result.canceled) return null;
  const tree = await workspace.choose(result.filePaths[0]);
  await persistContext();
  return tree;
});
handle("workspace:current", async () => {
  return workspace.root
    ? { name: path.basename(workspace.root), entries: await workspace.list("") }
    : null;
});
handle("workspace:list", async (relative) => {
  return workspace.list(relative);
});
handle("workspace:scan", async (request) => {
  workspaceScan?.abort();
  const controller = new AbortController();
  workspaceScan = controller;
  try {
    return await scanWorkspace(workspace, request, controller.signal);
  } finally {
    if (workspaceScan === controller) workspaceScan = undefined;
  }
});
handle("workspace:cancel-scan", () => {
  workspaceScan?.abort();
});
handle("workspace:open", async (relative) => {
  return readDocument(await workspace.document(relative));
});
handle("asset:read", async (src) => {
  return workspace.image(src, currentPath);
});
handle("asset:stylesheet", async (src, id) => {
  if (id !== sessionId || !/\.html?$/i.test(currentPath || ""))
    throw Error("无可用的 HTML 文档");
  return workspace.stylesheet(src, currentPath);
});
handle("asset:import", async (data) => {
  return workspace.importImage(data, currentPath);
});

const importedBatches = new Map();
handle("asset:import-batch", async (data, id) => {
  if (id !== sessionId || nativeSaving || resetting) throw Error("文档已切换");
  if (!Array.isArray(data) || data.length > 20)
    throw Error("每次最多插入 20 张图片");
  const documentPath = currentPath,
    files = [],
    sources = [];
  try {
    for (const image of data) {
      const src = await workspace.importImage(image, documentPath);
      sources.push(src);
      if (documentPath)
        files.push(path.resolve(path.dirname(documentPath), src));
    }
    if (id !== sessionId || documentPath !== currentPath)
      throw Error("文档已切换");
    const token = randomUUID();
    importedBatches.set(token, files);
    return { token, sources };
  } catch (error) {
    await cleanupFiles(files);
    throw error;
  }
});
handle("asset:finish-batch", async (token, keep) => {
  const files = importedBatches.get(token);
  importedBatches.delete(token);
  if (!keep && files) await cleanupFiles(files);
});

handle("document:save", async (text, saveAs, suggestedName, id, resources) => {
  if (nativeSaving || resetting) throw Error("另一个文件操作正在进行");
  nativeSaving = true;
  const created = [];
  try {
    if (id !== sessionId) throw Error("文档已切换，请重试保存");
    validate(text);
    if (format.encoding === "GB18030" && !saveAs)
      throw Error("GB18030 文件请用「另存为」保存 UTF-8 副本");
    let target = currentPath,
      expectedHash;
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
      target = await fs.realpath(result.filePath).catch((e) => {
        if (e.code !== "ENOENT") throw e;
        return result.filePath;
      });
    }
    expectedHash = await fileDigest(target);
    if (target === currentPath && lastSaved !== null) {
      if (expectedHash !== lastSaved) {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          message:
            expectedHash !== null
              ? "文件已被其他程序修改"
              : "原文件已移动或删除",
          detail: "是否将当前内容写入原路径？",
          buttons: ["取消", "写入"],
          defaultId: 0,
          cancelId: 0,
        });
        if (response !== 1) return null;
      } else if (!saveAs && digest(text) === baseline) {
        return { name: path.basename(target), format, unchanged: true };
      }
    }
    let nextFormat = format;
    if (format.encoding === "GB18030") {
      if (path.resolve(target) === path.resolve(currentPath))
        throw Error("请选择与原文件不同的路径");
      nextFormat = { ...format, encoding: "UTF-8", bom: false };
    }
    const bytes = encode(text, nextFormat);
    if (id !== sessionId) throw Error("文档已切换，请重试保存");
    if (
      saveAs &&
      !(await copyRelativeResources(
        workspace,
        resources,
        currentPath,
        target,
        created,
        async (skipped) => {
          const { response } = await dialog.showMessageBox(win, {
            type: "warning",
            message: `有 ${skipped.length} 项资源无法随文档复制`,
            detail: skipped.slice(0, 5).join("\n"),
            buttons: ["取消", "继续另存"],
            defaultId: 0,
            cancelId: 0,
          });
          return response === 1;
        },
      ))
    )
      return null;
    await atomicWrite(target, bytes, async () => {
      if ((await fileDigest(target)) !== expectedHash)
        throw Error("文件在保存期间再次变化，请重试。");
    });
    format = { ...nextFormat, mixed: false };
    currentPath = target;
    lastSaved = digest(bytes);
    baseline = digest(text);
    await persistContext();
    return { name: path.basename(target), format };
  } catch (error) {
    await cleanupFiles(created);
    throw error;
  } finally {
    nativeSaving = false;
  }
});
handle("document:export", async (content, extension) => {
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
handle("view:navigation", (visible) => {
  if (process.platform !== "darwin" && typeof visible === "boolean")
    win.setMenuBarVisibility(visible);
});
if (singleInstance)
  app.whenReady().then(async () => {
    journal = new RecoveryJournal(
      path.join(app.getPath("userData"), "recovery"),
    );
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
      if (rendererReady && !allowClose && !win.webContents.isCrashed()) {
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
                  { label: "关于 Quil", click: command("about") },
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
            {
              label: "快速打开…",
              accelerator: "CmdOrCtrl+P",
              click: command("quick-open"),
            },
            { label: "保存", click: command("save") },
            { label: "另存为…", click: command("save-as") },
            { label: "以 GB18030 打开…", click: command("open-legacy") },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "编辑",
          submenu: [
            { label: "撤销", click: command("undo") },
            { label: "重做", click: command("redo") },
            {
              label: "搜索工作区…",
              accelerator: "CmdOrCtrl+Shift+F",
              click: command("workspace-search"),
            },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ],
        },
        {
          label: "帮助",
          submenu: [{ label: "关于 Quil", click: command("about") }],
        },
        {
          label: "视图",
          submenu: [
            {
              label: "命令面板…",
              accelerator: "CmdOrCtrl+K",
              click: command("command-palette"),
            },
            {
              label: "专注 → 分屏 → 源码（Cmd/Ctrl+Shift+P）",
              click: command("cycle"),
            },
            { label: "纯享模式", click: command("distraction-free") },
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
