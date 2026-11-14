import { fileKind, prettyJson, jsonError, plainHtml } from "./formats";
import { json } from "@codemirror/lang-json";
import { foldGutter, bracketMatching } from "@codemirror/language";
import { patchPreview } from "./incremental-preview";
import { EditorState, Compartment } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
} from "@codemirror/view";
import {
  history,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
  undo,
  redo,
} from "@codemirror/commands";
import { markdown, markdownKeymap } from "@codemirror/lang-markdown";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";
import {
  searchKeymap,
  highlightSelectionMatches,
  openSearchPanel,
  getSearchQuery,
  searchPanelOpen,
} from "@codemirror/search";
import { modeField, changeMode, livePreview, type Mode } from "./live-preview";
import { renderMarkdown, renderDiagrams, markdownFormat } from "./markdown";
import { readSettings, readDraft, store } from "./storage";
import { sample } from "./sample";
import "./style.css";
import { configureAssets, resetAssets, hydrateImages } from "./assets";
import { setupFormatting } from "./formatting";
import { setupObjects } from "./objects";
import { setupFileTree, type WorkspaceBridge } from "./file-tree";
import { setupScrollSync, sourcePosition, sourceTop } from "./scroll-sync";
interface Desktop extends WorkspaceBridge {
  readRecovery: () => Promise<{ text: string; name: string } | null>;
  writeRecovery: (record: { text: string; name: string }) => Promise<boolean>;
  closeReady: () => Promise<void>;
  readImage: (src: string) => Promise<string>;
  importImage: (data: string) => Promise<string>;
  reset: () => Promise<void>;
  open: () => Promise<{ text: string; name: string } | null>;
  save: (
    text: string,
    saveAs: boolean,
    name?: string,
  ) => Promise<{ name: string } | null>;
  exportFile: (content: string, extension: string) => Promise<boolean>;
  onCommand: (cb: (command: string) => void) => void;
}
declare global {
  interface Window {
    quil?: Desktop;
  }
}
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
configureAssets(window.quil?.readImage);
const settings = readSettings();
const draft = window.quil
  ? ((await window.quil.readRecovery().catch(() => null)) ?? readDraft())
  : readDraft();
if (!draft && window.quil) await window.quil.reset();
let name = draft?.name || "开始写作.md";
let active = true,
  dirty = false,
  previewTimer = 0,
  draftTimer = 0,
  outlineTimer = 0,
  queuedMode: Mode | null = null,
  locked = false;
const icons = { sidebar: "▤", focus: "▱", split: "◫", source: "‹›" };
$("#app").innerHTML =
  `<header class="titlebar"><div class="brand"><img class="brand-mark brand-icon" src="./favicon.svg" alt="Quil"> Quil <span class="version">一个安静的写作空间</span></div><div id="filename"></div><button id="save" class="quiet">保存 <kbd>⌘ S</kbd></button></header>
<div class="toolbar"><div class="tools"><button id="sidebar-toggle" title="切换侧栏" aria-label="切换侧栏">${icons.sidebar}</button><span class="tool-separator"></span><button id="new" title="新建文档">＋</button><button id="open" title="打开 Markdown / TXT / JSON 文件">打开</button><span class="tool-separator"></span><button data-format="heading" title="标题">H₁</button><button data-format="bold" title="加粗"><b>B</b></button><button data-format="italic" title="斜体"><i>I</i></button><button data-format="link" title="链接">↗</button><button data-format="code" title="代码">{ }</button><button id="insert-table" title="插入表格" aria-label="插入表格">▦</button><button id="insert-image" title="插入图片" aria-label="插入图片">▧</button><button id="search" title="查找替换（⌘/Ctrl F）">⌕</button></div><div class="view-tools"><label id="sync-label"><input id="sync" type="checkbox">同步滚动</label><div class="mode-group" role="radiogroup" aria-label="编辑模式">${(["focus", "split", "source"] as Mode[]).map((mode, i) => `<button role="radio" data-mode="${mode}" aria-label="${["专注模式", "分屏模式", "仅源码模式"][i]}" title="${["专注模式", "分屏模式", "仅源码模式"][i]}"><span>${icons[mode]}</span><span class="mode-label">${["专注", "分屏", "源码"][i]}</span></button>`).join("")}</div><button id="more" title="更多设置" aria-label="更多设置">•••</button></div></div>
<div class="workspace"><aside id="sidebar"><div class="sidebar-heading">工作空间 <span>LOCAL</span></div><button id="document" class="document-item"><span>▧</span><span id="document-name"></span></button><div id="file-tree"></div><div class="outline-heading">文档大纲 <span id="heading-count"></span></div><nav id="outline" aria-label="文档大纲"></nav><div class="sidebar-bottom"><span class="local-dot"></span> 灵感在这里，安心落笔。</div></aside><main id="workspace"><div id="empty" hidden><span class="empty-mark">Q</span><h1>下一页，从这里开始。</h1><p>打开 Markdown、TXT 或 JSON，或写下新的想法。</p><button id="empty-new">新建文档</button><button id="empty-open">打开文件</button></div><section id="editor-pane"><div class="pane-label" id="editor-label">MARKDOWN <span>可编辑</span></div><div id="editor"></div></section><div id="divider" role="separator" aria-label="调整分栏比例" aria-orientation="vertical" tabindex="0"></div><section id="preview-pane"><div class="pane-label">PREVIEW <span>实时预览 · 只读</span></div><div id="preview" class="prose" tabindex="0"></div></section></main></div>
<footer><div><span class="local-dot"></span><span id="save-status">已在本地恢复</span></div><div><span id="position"></span><span id="word-count"></span><span id="format-status">Markdown</span><span>UTF-8</span></div></footer>
<div id="menu" hidden><div class="menu-caption">写作偏好</div><label><input type="checkbox" id="line-numbers">显示源码行号</label><label><input type="checkbox" id="typewriter">打字机模式</label><label><input type="checkbox" id="dim">对焦当前段落</label><label><input type="checkbox" id="readonly">只读锁定</label><button id="cycle">循环切换视角 <kbd>⌘/Ctrl ⇧ P</kbd></button><small>专注 → 分屏 → 源码 → 专注</small><hr><button id="export-md">导出 Markdown</button><button id="export-html">导出 HTML</button><button id="print">打印 / 导出 PDF</button><button id="close">关闭文档</button></div><div id="toast" role="status"></div><input id="file-input" type="file" accept=".md,.markdown,.mdown,.txt,.json" hidden>`;
const languageConfig = new Compartment();
const lineConfig = new Compartment(),
  readonlyConfig = new Compartment();
function languageExtensions() {
  return fileKind(name) === "json"
    ? [json(), foldGutter(), bracketMatching()]
    : fileKind(name) === "markdown"
      ? [markdown(), keymap.of(markdownKeymap)]
      : [];
}
function configureFormat() {
  const kind = fileKind(name);
  $("#workspace").dataset.format = kind;
  $("#editor-label").innerHTML = `${kind === "text" ? "TXT" : kind.toUpperCase()} <span>可编辑</span>`;
  $("#format-status").title = "";
  $("#format-status").textContent =
    kind === "markdown" ? "Markdown" : kind === "text" ? "纯文本" : "JSON";
  document
    .querySelectorAll<HTMLButtonElement>(
      "[data-mode],[data-format],#heading-picker,#insert-table,#insert-image",
    )
    .forEach((b) => (b.disabled = kind !== "markdown" || !active));
  const select = document.querySelector<HTMLSelectElement>("#file-kind");
  if (select) select.value = kind;
  $("#export-md").textContent =
    kind === "markdown"
      ? "导出 Markdown"
      : kind === "json"
        ? "导出 JSON"
        : "导出 TXT";
  const b = document.querySelector<HTMLButtonElement>("#format-json");
  if (b) b.hidden = kind !== "json";
}
function formatJsonDocument(notify = true) {
  if (fileKind(name) !== "json" || locked || view.composing) return;
  try {
    const source = view.state.doc.toString(),
      formatted = prettyJson(source);
    if (source !== formatted)
      view.dispatch({
        changes: { from: 0, to: source.length, insert: formatted },
        selection: {
          anchor: Math.min(view.state.selection.main.head, formatted.length),
        },
        userEvent: "input.format",
      });
  } catch (e) {
    if (notify) toast("JSON 语法有误，保留原文：" + String(e));
  }
}
function createState(doc: string) {
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [
      EditorState.phrases.of({
        Find: "查找",
        Replace: "替换",
        next: "下一个",
        previous: "上一个",
        all: "全部",
        "match case": "区分大小写",
        regexp: "正则表达式",
        "by word": "全词匹配",
        replace: "替换",
        "replace all": "全部替换",
        close: "关闭",
        "No matches": "无匹配结果",
      }),
      history(),
      languageConfig.of(languageExtensions()),
      syntaxHighlighting(defaultHighlightStyle),
      drawSelection(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      EditorView.lineWrapping,
      modeField,
      livePreview,
      lineConfig.of([]),
      readonlyConfig.of([]),
      keymap.of([
        ...historyKeymap,
        ...searchKeymap,

        ...defaultKeymap,
        indentWithTab,
        {
          key: "Mod-b",
          run: () => {
            format("bold");
            return true;
          },
        },
        {
          key: "Mod-i",
          run: () => {
            format("italic");
            return true;
          },
        },
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          if (
            fileKind(name) === "json" &&
            update.transactions.some((t) => t.isUserEvent("input.paste"))
          )
            queueMicrotask(() => formatJsonDocument(false));
          dirty = true;
          updateTitle();
          clearTimeout(draftTimer);
          draftTimer = window.setTimeout(saveDraft, 350);
          schedulePreview();
          clearTimeout(outlineTimer);
          outlineTimer = window.setTimeout(updateOutline, 150);
        }
        if (!update.docChanged && settings.mode === "split")
          queueMicrotask(highlightPreviewSearch);
        if (update.docChanged || update.selectionSet) {
          updateStatus();
          if (
            settings.typewriter &&
            update.selectionSet &&
            update.transactions.some((t) => t.isUserEvent("input"))
          )
            queueMicrotask(() =>
              view.dispatch({
                effects: EditorView.scrollIntoView(
                  view.state.selection.main.head,
                  { y: "center" },
                ),
              }),
            );
        }
      }),
      EditorView.domEventHandlers({
        compositionend: () => {
          if (queuedMode) {
            const mode = queuedMode;
            queuedMode = null;
            setTimeout(() => setMode(mode), 0);
          }
          return false;
        },
        paste: (event) => acceptImages(event.clipboardData?.files, event),
        drop: (event) => acceptImages(event.dataTransfer?.files, event),
      }),
    ],
  });
}
const view = new EditorView({
  parent: $("#editor"),
  state: createState(draft?.text ?? sample),
});
function toast(message: string) {
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  setTimeout(() => $("#toast").classList.remove("visible"), 3500);
}
async function saveDraft() {
  if (!active) return true;
  const record = { text: view.state.doc.toString(), name };
  const ok = window.quil
    ? await window.quil.writeRecovery(record).catch(() => false)
    : store("quil.draft", record);
  $("#save-status").textContent = ok
    ? "草稿已保存在此设备"
    : "本地存储不可用，请手动保存";
  return ok;
}
function persist() {
  if (!store("quil.settings", settings))
    toast("配置暂存于本次会话，本地存储不可用。");
}
function updateTitle() {
  $("#filename").textContent = active
    ? `${dirty ? "• " : ""}${name}`
    : "未打开文档";
  $("#document-name").textContent = name;
  document.title = `${name} — Quil`;
}
function updateStatus() {
  if (fileKind(name) === "json") {
    const error = jsonError(view.state.doc.toString());
    $("#format-status").textContent = error
      ? "JSON · 语法有误"
      : "JSON · 有效";
    $("#format-status").title = error;
  }
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const picker = document.querySelector<HTMLButtonElement>("#heading-picker");
  if (picker) {
    const level = /^#{1,6}(?=\s)/.exec(line.text)?.[0].length;
    picker.textContent = level ? `H${level} ▾` : "正文 ▾";
  }
  $("#position").textContent =
    `行 ${line.number}，列 ${view.state.selection.main.head - line.from + 1}`;
  $("#word-count").textContent =
    `${view.state.doc.length.toLocaleString()} 字符`;
}
function updateOutline() {
  if (fileKind(name) !== "markdown") {
    $("#outline").replaceChildren();
    $("#heading-count").textContent = "";
    return;
  }
  const outline = $("#outline");
  outline.replaceChildren();
  let fence = false,
    count = 0;
  for (let i = 1; i <= view.state.doc.lines; i++) {
    const line = view.state.doc.line(i);
    if (/^\s*(```|~~~)/.test(line.text)) fence = !fence;
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line.text);
    if (!match) continue;
    const button = document.createElement("button");
    button.textContent = match[2];
    button.style.paddingLeft = `${18 + (match[1].length - 1) * 13}px`;
    button.onclick = () => {
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "start" }),
      });
      view.focus();
    };
    outline.append(button);
    count++;
  }
  $("#heading-count").textContent = String(count);
}
function schedulePreview() {
  clearTimeout(previewTimer);
  if (settings.mode !== "split" || !active) return;
  const large = view.state.doc.length > 500000;
  if (large) $("#save-status").textContent = "大文档预览可能延迟";
  previewTimer = window.setTimeout(updatePreview, large ? 300 : 55);
}
function updatePreview() {
  if (fileKind(name) !== "markdown") return;
  if (settings.mode !== "split" || !active) return;
  const preview = $("#preview");
  patchPreview(preview, renderMarkdown(view.state.doc.toString(), true));
  void Promise.all([renderDiagrams(preview), hydrateImages(preview)]).then(() =>
    scrollSync.refresh(),
  );
  scrollSync.refresh();
  highlightPreviewSearch();
}
function highlightPreviewSearch() {
  const preview = $("#preview");
  for (const mark of preview.querySelectorAll("mark.search-hit")) {
    mark.replaceWith(document.createTextNode(mark.textContent || ""));
  }
  preview.normalize();
  if (!searchPanelOpen(view.state)) return;
  const query = getSearchQuery(view.state);
  if (!query.search || !query.valid) return;
  const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (node.parentElement?.closest(".katex,svg")) continue;
    const text = node.data,
      cursor = query.getCursor(EditorState.create({ doc: text }));
    const fragment = document.createDocumentFragment();
    let offset = 0,
      found = false;
    for (let match = cursor.next(); !match.done; match = cursor.next()) {
      const { from, to } = match.value;
      if (to === from) continue;
      fragment.append(text.slice(offset, from));
      const mark = document.createElement("mark");
      mark.className = "search-hit";
      mark.textContent = text.slice(from, to);
      fragment.append(mark);
      offset = to;
      found = true;
    }
    if (found) {
      fragment.append(text.slice(offset));
      node.replaceWith(fragment);
    }
  }
}
let modeEpoch = 0;
let preservedModeAnchor: number | null = null;
let lastModeScrollTop = 0;
function setMode(mode: Mode) {
  if (!active) return;
  if (fileKind(name) !== "markdown") mode = "source";
  if (view.composing) {
    queuedMode = mode;
    view.contentDOM.blur();
    return;
  }
  scrollSync.suspend();
  const epoch = ++modeEpoch;
  const anchor =
    preservedModeAnchor !== null &&
    Math.abs(view.scrollDOM.scrollTop - lastModeScrollTop) < 1
      ? preservedModeAnchor
      : sourcePosition(view);
  settings.mode = mode;
  $("#workspace").dataset.mode = mode;
  view.dispatch({
    effects: [
      changeMode.of(mode),
      lineConfig.reconfigure(
        mode !== "focus" && settings.showLineNumbers ? lineNumbers() : [],
      ),
    ],
  });
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    const selected = b.dataset.mode === mode;
    b.setAttribute("aria-checked", String(selected));
    b.tabIndex = selected ? 0 : -1;
  });
  $("#sync-label").hidden = mode !== "split";
  $("#editor-label").hidden = mode === "focus";
  clearTimeout(previewTimer);
  if (mode === "split") updatePreview();
  else $("#preview").replaceChildren();
  requestAnimationFrame(() => {
    if (epoch !== modeEpoch) return;
    view.dispatch({
      effects: EditorView.scrollIntoView(
        view.state.doc.line(
          Math.min(view.state.doc.lines, Math.max(1, Math.floor(anchor))),
        ).from,
        { y: "start", yMargin: 0 },
      ),
    });
    requestAnimationFrame(() => {
      if (epoch !== modeEpoch) return;
      view.scrollDOM.scrollTop = sourceTop(view, anchor);
      preservedModeAnchor = anchor;
      lastModeScrollTop = view.scrollDOM.scrollTop;
      if (mode === "split") scrollSync.refresh();
    });
  });
  persist();
}
function cycle() {
  setMode(
    (["focus", "split", "source"] as Mode[])[
      (["focus", "split", "source"].indexOf(settings.mode) + 1) % 3
    ],
  );
}
function applyLayout() {
  $("#sidebar").hidden = !settings.sidebar;
  $("#workspace").style.setProperty("--ratio", `${settings.ratio * 100}%`);
  $("#workspace").classList.toggle("typewriter", settings.typewriter);
  $("#workspace").classList.toggle("dim", settings.dim);
  $("#divider").setAttribute(
    "aria-valuenow",
    String(Math.round(settings.ratio * 100)),
  );
  $("#divider").setAttribute("aria-valuemin", "20");
  $("#divider").setAttribute("aria-valuemax", "80");
}
function format(kind: string) {
  if (["bold", "italic", "link", "code"].includes(kind)) {
    formatting.inline(kind);
    return;
  }
  if (locked || !active) return;
  const selection = view.state.selection.main,
    selected = view.state.sliceDoc(selection.from, selection.to);
  const pair: Record<string, [string, string]> = {
    bold: ["**", "**"],
    italic: ["*", "*"],
    link: ["[", "](https://)"],
    code: ["`", "`"],
    heading: ["# ", ""],
  };
  const [before, after] = pair[kind];
  view.dispatch({
    changes: {
      from: selection.from,
      to: selection.to,
      insert: before + selected + after,
    },
    selection: {
      anchor: selection.from + before.length,
      head: selection.to + before.length,
    },
    userEvent: "input",
  });
  view.focus();
}
let saving = false;
async function save(saveAs = false) {
  if (!active || saving) return;
  saving = true;
  const snapshot = view.state.doc;
  try {
    if (window.quil) {
      const result = await window.quil.save(snapshot.toString(), saveAs, name);
      if (!result) return;
      name = result.name;
      view.dispatch({
        effects: languageConfig.reconfigure(languageExtensions()),
      });
      configureFormat();
      setMode(settings.mode);
      resetAssets();
      view.dispatch({ effects: changeMode.of(settings.mode) });
      void hydrateImages(view.dom);
      schedulePreview();
      void fileTree.refresh();
    } else download(view.state.doc.toString(), name, "text/markdown");
    dirty = view.state.doc !== snapshot;
    updateTitle();
    saveDraft();
    toast("文档已保存");
  } catch (error) {
    toast(`保存失败：${String(error)}`);
  } finally {
    saving = false;
  }
}
function download(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function canReplace() {
  if (saving) {
    toast("正在保存，请稍候再切换文件。");
    return false;
  }
  return (
    !dirty || confirm("当前内容尚未保存到文件。继续将替换当前草稿，是否继续？")
  );
}
// A new document starts a new history; mode changes never recreate the editor.
function locationReloadDocument(text: string, filename: string) {
  resetAssets();
  clearTimeout(draftTimer);
  active = true;
  dirty = false;
  const originalText = text;
  name = filename;
  if (fileKind(name) === "json") {
    try {
      text = prettyJson(text);
    } catch {}
  }
  dirty = text !== originalText;
  preservedModeAnchor = null;
  view.setState(createState(text));
  $("#empty").hidden = true;
  document
    .querySelectorAll<HTMLButtonElement>(
      "[data-mode],[data-format],#save,#search,#export-md,#export-html,#print,#cycle",
    )
    .forEach((b) => (b.disabled = false));
  locked = false;
  $<HTMLInputElement>("#readonly").checked = false;
  configureFormat();
  setMode(settings.mode);
  updateTitle();
  updateOutline();
  updateStatus();
  saveDraft();
  view.focus();
}
async function open() {
  if (!canReplace()) return;
  try {
    if (window.quil) {
      const doc = await window.quil.open();
      if (doc) locationReloadDocument(doc.text, doc.name);
    } else $("#file-input").click();
  } catch (e) {
    toast(`打开失败：${String(e)}`);
  }
}
async function newDocument() {
  if (!canReplace()) return;
  await window.quil?.reset();
  locationReloadDocument("", "未命名.md");
}
async function exportFile(extension: string) {
  if (extension === "md" && fileKind(name) !== "markdown") {
    download(view.state.doc.toString(), name, "text/plain");
    return;
  }
  if (!active) return;
  const text = view.state.doc.toString();
  const exportRoot = document.createElement("div");
  exportRoot.hidden = true;
  exportRoot.innerHTML =
    fileKind(name) === "markdown" ? renderMarkdown(text) : plainHtml(text);
  document.body.append(exportRoot);
  try {
    await Promise.all([renderDiagrams(exportRoot), hydrateImages(exportRoot)]);
    for (const formula of exportRoot.querySelectorAll(".katex")) {
      const math = formula.querySelector("math");
      if (math) formula.replaceWith(math.cloneNode(true));
    }
  } finally {
    exportRoot.remove();
  }
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'"><title>Quil 文档</title><style>body{max-width:780px;margin:60px auto;padding:0 24px;font:17px/1.8 system-ui;color:#30342f}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px}pre{white-space:pre-wrap;background:#f4f4f2;padding:20px}img{max-width:100%}</style><body>${exportRoot.innerHTML}</body></html>`;
  const content = extension === "html" ? html : text;
  try {
    if (window.quil) await window.quil.exportFile(content, extension);
    else
      download(
        content,
        name.replace(/\.[^.]+$/, "") + "." + extension,
        extension === "html" ? "text/html" : "text/markdown",
      );
  } catch (e) {
    toast(`导出失败：${String(e)}`);
  }
}
function acceptImages(files: FileList | undefined, event: Event) {
  if (locked || fileKind(name) !== "markdown" || !files?.length) return false;
  const images = [...files].filter((f) =>
    ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(f.type),
  );
  if (!images.length) return false;
  event.preventDefault();
  for (const file of images) {
    if (file.size > 5 * 1024 * 1024) {
      toast("图片超过 5MB，请压缩后插入。");
      continue;
    }
    const reader = new FileReader();
    const documentState = view.state.doc;
    reader.onload = async () => {
      if (!active || locked || view.state.doc !== documentState) {
        toast("文档已变化，请重新插入图片。");
        return;
      }
      try {
        const src = window.quil
          ? await window.quil.importImage(String(reader.result))
          : String(reader.result);
        if (view.state.doc !== documentState) return;
        view.dispatch(
          view.state.replaceSelection(
            `![${file.name.replace(/[\[\]\\]/g, "")}](${src})`,
          ),
        );
      } catch (e) {
        toast(`图片插入失败：${e}`);
      }
    };
    reader.readAsDataURL(file);
  }
  return true;
}
const scrollSync = setupScrollSync(
  view,
  $("#preview"),
  () => settings.mode === "split" && settings.syncScroll,
);
const kinds = document.createElement("select");
kinds.id = "file-kind";
kinds.setAttribute("aria-label", "文档格式");
kinds.innerHTML =
  '<option value="markdown">Markdown</option><option value="text">TXT</option><option value="json">JSON</option>';
document.querySelector(".tools")!.append(kinds);
kinds.onchange = async () => {
  if (!active || locked || saving) {
    kinds.value = fileKind(name);
    return;
  }
  name =
    name.replace(/\.[^.]+$/, "") +
    ({ markdown: ".md", text: ".txt", json: ".json" }[kinds.value] || ".md");
  await window.quil?.reset();
  dirty = true;
  view.dispatch({ effects: languageConfig.reconfigure(languageExtensions()) });
  configureFormat();
  setMode(settings.mode);
  updateTitle();
  updateOutline();
  saveDraft();
};
const jsonButton = document.createElement("button");
jsonButton.id = "format-json";
jsonButton.textContent = "格式化 JSON";
jsonButton.onclick = () => formatJsonDocument();
document.querySelector(".tools")!.append(jsonButton);
const formatting = setupFormatting(
  view,
  () => active && !locked && fileKind(name) === "markdown",
);
const objects = setupObjects(
  view,
  () => active && !locked && fileKind(name) === "markdown",
  toast,
);
$("#insert-table").onclick = () => objects.insert("table");
$("#insert-image").onclick = () => objects.insert("image");
const fileTree = setupFileTree(
  $("#file-tree"),
  window.quil,
  async (entry) => {
    if (!canReplace()) return false;
    try {
      const doc = await window.quil!.openWorkspaceFile(entry.path);
      locationReloadDocument(doc.text, doc.name);
      return true;
    } catch (e) {
      toast(`打开失败：${e}`);
      return false;
    }
  },
  toast,
);
$("#preview").addEventListener("drop", (event) =>
  acceptImages(event.dataTransfer?.files, event),
);
$("#preview").addEventListener("dragover", (event) => event.preventDefault());
const divider = $("#divider");
divider.addEventListener("pointerdown", (event) => {
  divider.setPointerCapture(event.pointerId);
  divider.classList.add("dragging");
});
divider.addEventListener("pointermove", (event) => {
  if (!divider.hasPointerCapture(event.pointerId)) return;
  const rect = $("#workspace").getBoundingClientRect();
  const narrow = window.innerWidth < 600;
  settings.ratio = Math.max(
    0.2,
    Math.min(
      0.8,
      narrow
        ? (event.clientY - rect.top) / rect.height
        : (event.clientX - rect.left) / rect.width,
    ),
  );
  applyLayout();
});
divider.addEventListener("pointerup", () => {
  divider.classList.remove("dragging");
  persist();
});
divider.ondblclick = () => {
  settings.ratio = 0.5;
  applyLayout();
  persist();
};
divider.onkeydown = (event) => {
  if (
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(
      event.key,
    )
  )
    return;
  event.preventDefault();
  settings.ratio =
    event.key === "Home"
      ? 0.5
      : Math.max(
          0.2,
          Math.min(
            0.8,
            settings.ratio +
              (["ArrowLeft", "ArrowUp"].includes(event.key) ? -0.02 : 0.02),
          ),
        );
  applyLayout();
  persist();
};
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-mode]",
)) {
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => setMode(button.dataset.mode as Mode);
  button.onkeydown = (event) => {
    if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      const modes: Mode[] = ["focus", "split", "source"];
      setMode(
        modes[
          (modes.indexOf(settings.mode) +
            (event.key === "ArrowRight" ? 1 : 2)) %
            3
        ],
      );
      $<HTMLButtonElement>(`[data-mode="${settings.mode}"]`).focus();
    }
  };
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-format]",
)) {
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => format(button.dataset.format!);
}
$("#new").onclick = newDocument;
$("#empty-new").onclick = newDocument;
$("#open").onclick = open;
$("#empty-open").onclick = open;
$("#save").onclick = () => void save();
$("#search").onclick = () => {
  openSearchPanel(view);
};
$("#sidebar-toggle").onclick = () => {
  settings.sidebar = !settings.sidebar;
  applyLayout();
  persist();
};
$("#more").onclick = () => {
  $("#menu").hidden = !$("#menu").hidden;
};
$("#cycle").onclick = cycle;
$("#export-md").onclick = () => void exportFile("md");
$("#export-html").onclick = () => void exportFile("html");
$("#print").onclick = async () => {
  const article = document.createElement("article");
  article.id = "print-content";
  article.className = "prose";
  article.innerHTML =
    fileKind(name) === "markdown"
      ? renderMarkdown(view.state.doc.toString())
      : plainHtml(view.state.doc.toString());
  document.body.append(article);
  await Promise.all([renderDiagrams(article), hydrateImages(article)]);
  window.print();
  article.remove();
};
$("#close").onclick = async () => {
  if (!canReplace()) return;
  active = false;
  await window.quil?.reset();
  clearTimeout(draftTimer);
  clearTimeout(previewTimer);
  $("#empty").hidden = false;
  $("#workspace").dataset.mode = "empty";
  $("#preview").replaceChildren();
  $("#menu").hidden = true;
  document
    .querySelectorAll<HTMLButtonElement>(
      "[data-mode],[data-format],#save,#search,#export-md,#export-html,#print,#cycle",
    )
    .forEach((b) => (b.disabled = true));
  $("#outline").replaceChildren();
  updateTitle();
  try {
    localStorage.removeItem("quil.draft");
  } catch {}
};
$<HTMLInputElement>("#file-input").onchange = async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) locationReloadDocument(await file.text(), file.name);
};
for (const [id, key] of [
  ["sync", "syncScroll"],
  ["line-numbers", "showLineNumbers"],
  ["typewriter", "typewriter"],
  ["dim", "dim"],
] as const) {
  const input = $<HTMLInputElement>("#" + id);
  input.checked = settings[key];
  input.onchange = () => {
    settings[key] = input.checked;
    if (key === "showLineNumbers") setMode(settings.mode);
    applyLayout();
    persist();
  };
}
$<HTMLInputElement>("#readonly").onchange = (event) => {
  locked = (event.target as HTMLInputElement).checked;
  view.dispatch({
    effects: readonlyConfig.reconfigure([
      EditorState.readOnly.of(locked),
      EditorView.editable.of(!locked),
    ]),
  });
};
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") $("#menu").hidden = true;
  if (!(event.metaKey || event.ctrlKey)) return;
  const key = event.key.toLowerCase();
  if (key === "p" && event.shiftKey) {
    event.preventDefault();
    cycle();
  } else if (key === "s") {
    event.preventDefault();
    void save(event.shiftKey);
  } else if (key === "o") {
    event.preventDefault();
    void open();
  } else if (key === "n") {
    event.preventDefault();
    newDocument();
  }
});
window.addEventListener("beforeunload", () => saveDraft());
window.quil?.onCommand(async (command) => {
  if (command === "flush-close") {
    if (await saveDraft()) await window.quil!.closeReady();
    else toast("恢复日志写入失败，请先保存文件再关闭。");
    return;
  }
  if (command === "save") void save();
  if (command === "open") void open();
  if (command === "new") newDocument();
  if (command === "cycle") cycle();
  if (command === "undo") undo(view);
  if (command === "redo") redo(view);
});
configureFormat();
updateTitle();
updateStatus();
updateOutline();
applyLayout();
setMode(settings.mode);
saveDraft();
// Stable format boundary: future formats can provide their own renderer without owning editor history.
void markdownFormat;
if (import.meta.env.DEV)
  Object.assign(window, {
    __quil: {
      scrollSync,
      objects,
      view,
      setMode,
      undo: () => undo(view),
      redo: () => redo(view),
      renderMarkdown,
      locationReloadDocument,
    },
  });
