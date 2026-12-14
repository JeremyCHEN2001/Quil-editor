import {
  browserDrafts,
  handoffBrowserDraft,
  initialBrowserDraft,
  newBrowserDraftId,
  rememberBrowserDraft,
  writeBrowserDraft,
  type BrowserDraft,
} from "./browser-drafts";
import { encodeBrowserText, readBrowserText } from "./browser-text-file";
import type { DiskState } from "./disk-changes";
import { setupDiskDiffDialog } from "./disk-diff-dialog";
import { locateHit, type SearchAnchor } from "./search-position";
import { fileKind, prettyJson, jsonError, plainHtml } from "./formats";
import { html } from "@codemirror/lang-html";
import { htmlResourceSources } from "./html-preview";
import { createHtmlPreviewPane } from "./html-preview-pane";
import { json } from "@codemirror/lang-json";
import { foldGutter, bracketMatching, syntaxTree } from "@codemirror/language";
import { patchPreview } from "./incremental-preview";
import {
  EditorState,
  Compartment,
  Text as EditorText,
  type ChangeDesc,
} from "@codemirror/state";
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
  isolateHistory,
  defaultKeymap,
  indentWithTab,
  undo,
  redo,
} from "@codemirror/commands";
import { markdown, markdownKeymap } from "@codemirror/lang-markdown";
import { editorHighlighting } from "./editor-highlighting";
import { mountGlassEffects } from "./glass-effects";
import {
  searchKeymap,
  highlightSelectionMatches,
  openSearchPanel,
  getSearchQuery,
  searchPanelOpen,
} from "@codemirror/search";
import { modeField, changeMode, livePreview, type Mode } from "./live-preview";
import {
  renderMarkdown,
  renderDiagrams,
  parsedMarkdown,
  releaseParsedMarkdown,
} from "./markdown";
import { readSettings, readDraft, store, themeOptions } from "./storage";
import { sample } from "./sample";
import "./style.css";
import {
  configureAssets,
  resetAssets,
  hydrateImages,
  localImageSources,
  readLocalImage,
  setRemoteImages,
} from "./assets";
import { setupFormatting } from "./formatting";
import { setupObjects } from "./objects";
import { setupFileTree, type WorkspaceBridge } from "./file-tree";
import { createPicker, filterByWords, type PickerItem } from "./picker";
import type { TreeEntry } from "./file-tree";
import { setupScrollSync, sourcePosition, sourceTop } from "./scroll-sync";
import {
  confirmReplacement,
  type Draft,
  type OpenedDocument,
  type TextFormat,
} from "./document-session";
interface Desktop extends WorkspaceBridge {
  diskState: (id: string) => Promise<DiskState | null>;
  adoptDisk: (id: string, hash: string) => Promise<boolean>;
  scanWorkspace: (request: {
    kind: "files" | "content";
    query?: string;
  }) => Promise<WorkspaceResults>;
  cancelWorkspaceScan: () => Promise<void>;
  readRecovery: () => Promise<Draft | null>;
  writeRecovery: (record: Draft) => Promise<boolean>;
  closeReady: () => Promise<void>;
  setNavigationVisible: (visible: boolean) => Promise<void>;
  confirmClose: () => Promise<number>;
  about: () => Promise<void>;
  readStylesheet: (path: string, id?: string) => Promise<string>;
  readImage: (src: string) => Promise<string>;
  importImage: (data: string) => Promise<string>;
  importImages: (
    data: string[],
    id?: string,
  ) => Promise<{ token: string; sources: string[] }>;
  finishImages: (token: string, keep: boolean) => Promise<void>;
  reset: () => Promise<string>;
  open: (encoding?: string) => Promise<OpenedDocument | null>;
  activate: (id: string) => Promise<void>;
  confirmReplace: () => Promise<number>;
  save: (
    text: string,
    saveAs: boolean,
    name: string,
    id?: string,
    resources?: string[],
  ) => Promise<{
    name: string;
    format: TextFormat;
    unchanged?: boolean;
  } | null>;
  exportFile: (content: string, extension: string) => Promise<boolean>;
  onCommand: (cb: (command: string) => void) => void;
}
interface SearchHit extends TreeEntry, SearchAnchor {
  line?: number;
  column?: number;
  query?: string;
  excerpt?: string;
}
interface WorkspaceResults {
  items: SearchHit[];
  limited: boolean;
  skipped: number;
  scanned: number;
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
document.documentElement.dataset.theme = settings.theme;
const browserSession = window.quil ? undefined : initialBrowserDraft();
const startingBrowserDraft = browserSession?.draft;
const draft: Draft | null = window.quil
  ? ((await window.quil.readRecovery().catch((error) => {
      const panel = document.createElement("p"),
        retry = document.createElement("button");
      panel.textContent = "草稿恢复未完成：" + String(error);
      retry.textContent = "重试恢复";
      retry.onclick = () => location.reload();
      $("#app").replaceChildren(panel, retry);
      throw error;
    })) ?? readDraft())
  : (startingBrowserDraft ?? null);
let sessionId = draft?.sessionId;
if (!sessionId && window.quil) sessionId = await window.quil.reset();
let textFormat = draft?.format;
let mixedSource = startingBrowserDraft?.mixedSource;
let browserDraftId = browserSession?.writerId ?? "";
let browserDraftPending = false;
let browserDraftSaved = !!startingBrowserDraft;
let replacing = false;
let name = draft?.name || "开始写作.md";
let htmlMode: Mode = "split";

let distractionFree = false;
let hasWorkspace = false;
let confirmedSave = "";
let saveError = "";
let failedSaveAs = false;
let confirmedTimer = 0;
const compactToolbar = matchMedia("(max-width: 960px)");
const narrowWindow = matchMedia("(max-width: 700px)");
let narrowSidebar = false;
function modeLabel(mode: Mode) {
  return mode === "focus"
    ? fileKind(name) === "html"
      ? "预览"
      : "即时编辑"
    : mode === "split"
      ? "分屏"
      : "源码";
}
let appliedNavigation: boolean | undefined;
const currentMode = () =>
  fileKind(name) === "html"
    ? htmlMode
    : fileKind(name) === "markdown"
      ? settings.mode
      : "source";
function availableModes(): Mode[] {
  switch (fileKind(name)) {
    case "markdown":
    case "html":
      return ["focus", "split", "source"];
    default:
      return ["source"];
  }
}
let active = true,
  dirty = draft?.dirty ?? !!draft,
  previewTimer = 0,
  draftTimer = 0,
  outlineTimer = 0,
  queuedMode: Mode | null = null,
  locked = false;
const icons = { sidebar: "▤", focus: "▱", split: "◫", source: "‹›" };
$("#app").innerHTML =
  `<header id="titlebar" class="titlebar"><div class="brand"><img class="brand-mark brand-icon" src="./favicon.svg" alt="Quil"> Quil</div><div class="file-summary"><span id="filename"></span><span id="file-status" role="status"></span><button id="save-retry" hidden>重试</button><button id="save-copy" hidden>另存为</button></div><button id="save" class="quiet">${window.quil ? "保存" : "下载副本"} <kbd>⌘ S</kbd></button></header>
<div id="disk-notice" hidden><span role="status" id="disk-label"></span><button id="disk-compare">查看差异</button><button id="disk-copy">另存为</button></div>
<dialog id="disk-diff"></dialog>
<div id="toolbar" class="toolbar"><div class="tools"><button id="sidebar-toggle" title="切换侧栏" aria-label="切换侧栏" aria-controls="sidebar">${icons.sidebar}</button><span class="tool-separator"></span><button id="new" aria-label="新建文档" title="新建文档">＋</button><button id="open" title="打开 Markdown / TXT / JSON / HTML 文件">打开</button><span class="tool-separator"></span><div id="md-tools"><button id="heading-picker" title="标题与正文" aria-haspopup="menu">H₁</button><button data-format="bold" title="加粗"><b>B</b></button><button data-format="italic" title="斜体"><i>I</i></button><button data-format="link" title="链接">↗</button><button data-format="code" title="代码">{ }</button><button id="insert-table" title="插入表格" aria-label="插入表格">▦</button><button id="insert-image" title="插入图片" aria-label="插入图片">▧</button></div><button id="search" aria-label="查找与替换" title="查找替换（⌘/Ctrl F）">⌕</button>
<select id="file-kind" aria-label="文档格式">
  <option value="markdown">Markdown</option><option value="text">TXT</option>
  <option value="json">JSON</option><option value="html">HTML</option>
</select>
<button id="format-json">格式化 JSON</button></div><div class="view-tools"><label id="sync-label"><input id="sync" type="checkbox">同步滚动</label><div class="mode-group" role="radiogroup" aria-label="编辑模式">${(["focus", "split", "source"] as Mode[]).map((mode) => `<button role="radio" data-mode="${mode}"><span aria-hidden="true">${icons[mode]}</span><span class="mode-label"></span></button>`).join("")}</div><select id="compact-mode" aria-label="当前视图"></select><span id="pure-slot"></span><button id="more" aria-controls="menu" aria-expanded="false" title="更多设置" aria-label="更多设置">•••</button>
<button id="help" title="帮助与教学">帮助</button></div></div>
<div class="workspace"><aside id="sidebar"><div id="side-switch" role="group" aria-label="侧栏内容" hidden><button id="side-files">文件</button><button id="side-outline">大纲</button></div><div id="document" class="document-item"><span>▧</span><span id="document-name"></span></div><div id="workspace-panel"><button id="quick-open">快速打开</button>
<button id="workspace-search">搜索工作区</button>
<div id="file-tree"></div></div><div id="outline-panel"><div class="outline-heading">文档大纲 <span id="heading-count"></span></div><nav id="outline" aria-label="文档大纲"></nav></div></aside><main id="workspace"><div id="empty" hidden><span class="empty-mark">Q</span><h1>下一页，从这里开始。</h1><p>打开 Markdown、TXT、JSON 或 HTML，或写下新的想法。</p><button id="empty-new">新建文档</button><button id="empty-open">打开文件</button></div><section id="editor-pane"><div class="pane-label" id="editor-label">MARKDOWN <span>可编辑</span></div><div id="editor"></div></section><div id="divider" role="separator" aria-label="调整分栏比例" aria-orientation="vertical" tabindex="0"></div><section id="preview-pane"><div class="pane-label">PREVIEW <span class="preview-actions"><span id="preview-label" aria-live="polite">实时预览 · 只读</span><span id="html-preview-controls" hidden><button type="button" id="preview-pause" aria-pressed="false">暂停自动刷新</button><button type="button" id="preview-refresh">刷新预览</button></span></span></div><div id="preview" class="prose" tabindex="0"></div></section></main></div>
<footer><details class="save-info"><summary>恢复记录</summary><div class="recovery-panel"><span id="save-status">正在准备草稿</span><button id="find-drafts" hidden>找回草稿</button></div></details><div class="status-details"><span id="position"></span><span id="word-count"></span><button type="button" id="format-status" disabled>Markdown</button><span id="encoding-status">UTF-8</span></div><div class="layout-controls"><button type="button" id="navigation-restore" aria-controls="titlebar toolbar" hidden>展开顶部导航</button><button type="button" id="sidebar-compact-toggle" aria-controls="sidebar" hidden>收起侧边栏</button><button type="button" id="distraction-free" aria-pressed="false" title="隐藏导航栏和侧栏 · Esc 退出">纯享模式</button></div></footer>
<div id="menu" hidden>
<div id="compact-tools"></div><button id="command-palette" title="命令面板（Cmd/Ctrl+K）">命令面板</button>
<fieldset class="theme-picker"><legend>主题</legend><div class="theme-options">
${themeOptions.map(({ id, label }) => `<label class="theme-option"><input type="radio" name="theme" value="${id}"${id === settings.theme ? " checked" : ""}><span class="theme-swatch" data-swatch="${id}" aria-hidden="true"></span>${label}</label>`).join("")}
</div></fieldset>
<div class="menu-caption">写作偏好</div><label><input type="checkbox" id="line-numbers">显示源码行号</label><label><input type="checkbox" id="typewriter">打字机模式</label><label><input type="checkbox" id="dim">对焦当前段落</label><label><input type="checkbox" id="readonly">只读锁定</label><button id="navigation-collapse" aria-controls="titlebar toolbar">收起顶部导航</button><button id="cycle">循环切换视角 <kbd>⌘/Ctrl ⇧ P</kbd></button><hr><label><input type="checkbox" id="remote-images">加载当前文档的 HTTPS 图片</label><button id="save-as"${window.quil ? "" : " hidden"}>另存为…</button><button id="export-md">导出 Markdown</button><button id="export-html">导出 HTML</button><button id="print">打印 / 导出 PDF</button><button id="close">关闭文档</button></div><div id="toast" role="status"></div><input id="file-input" type="file" accept=".md,.markdown,.mdown,.txt,.json,.html,.htm" hidden>`;
if (settings.theme === "glass") mountGlassEffects();
$("#save kbd").textContent = /Mac/i.test(navigator.platform) ? "⌘ S" : "Ctrl S";
const htmlPreview = createHtmlPreviewPane(
  $("#preview"),
  $<HTMLButtonElement>("#preview-pause"),
  $("#preview-label"),
  readLocalImage,
  async (path) => window.quil?.readStylesheet(path, sessionId),
  () => {
    if (distractionFree && !document.querySelector("dialog[open]"))
      toggleDistractionFree();
  },
  findInDocument,
);
const languageConfig = new Compartment();
const lineConfig = new Compartment(),
  readonlyConfig = new Compartment();
function languageExtensions(filename = name) {
  switch (fileKind(filename)) {
    case "html":
      return [html({ autoCloseTags: false }), foldGutter(), bracketMatching()];
    case "json":
      return [json(), foldGutter(), bracketMatching()];
    case "markdown":
      return [markdown(), keymap.of(markdownKeymap)];
    default:
      return [];
  }
}
function updateSidebar() {
  const outline = active && fileKind(name) === "markdown";
  const showFiles = !outline || !settings.outlineSidebar;
  $("#side-switch").hidden = !hasWorkspace || !outline;
  $("#side-files").setAttribute("aria-pressed", String(showFiles));
  $("#side-outline").setAttribute("aria-pressed", String(!showFiles));
  $("#workspace-panel").hidden = !window.quil || (hasWorkspace && !showFiles);
  $("#outline-panel").hidden = !outline || (hasWorkspace && showFiles);
  $("#quick-open").hidden = $("#workspace-search").hidden = !hasWorkspace;
}
function configureFormat() {
  const kind = fileKind(name);
  $("#workspace").dataset.format = kind;
  updateSidebar();
  $("#md-tools").hidden = !active || kind !== "markdown";
  const modes = availableModes();
  $(".mode-group").hidden = $("#compact-mode").hidden =
    !active || modes.length < 2;
  $("#cycle").hidden = modes.length < 2;
  const compact = $<HTMLSelectElement>("#compact-mode");
  compact.replaceChildren(
    ...modes.map((mode) => new Option(modeLabel(mode), mode)),
  );
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-mode]",
  )) {
    const label = modeLabel(button.dataset.mode as Mode);
    button.querySelector(".mode-label")!.textContent = label;
    button.setAttribute("aria-label", label + "模式");
    button.title = label;
  }
  $("#editor-label").innerHTML =
    `${kind === "text" ? "TXT" : kind.toUpperCase()} <span>可编辑</span>`;
  const status = $<HTMLButtonElement>("#format-status");
  $("#encoding-status").before(status);
  status.title = "";
  status.disabled = true;
  diagnosedDocument = undefined;
  $("#format-status").textContent =
    kind === "markdown"
      ? "Markdown"
      : kind === "text"
        ? "纯文本"
        : kind.toUpperCase();
  document
    .querySelectorAll<HTMLButtonElement>(
      "button[data-format],#heading-picker,#insert-table,#insert-image",
    )
    .forEach((b) => (b.disabled = kind !== "markdown" || !active));
  document
    .querySelectorAll<HTMLButtonElement>("button[data-mode]")
    .forEach((button) => {
      button.disabled = !active || (kind !== "markdown" && kind !== "html");
    });
  $("#html-preview-controls").hidden = kind !== "html";
  $("#preview-label").textContent =
    kind === "html" ? "静态预览" : "实时预览 · 只读";
  $("#export-md").hidden = kind === "html";
  $("#export-html").hidden = kind === "html";
  $("#print").textContent =
    kind === "html" ? "打印源码 / 导出 PDF" : "打印 / 导出 PDF";
  $<HTMLInputElement>("#remote-images").closest("label")!.hidden =
    kind === "html";
  const select = document.querySelector<HTMLSelectElement>("#file-kind");
  if (select) select.value = kind;
  $("#export-md").textContent =
    kind === "markdown"
      ? "导出 Markdown"
      : kind === "json"
        ? "导出 JSON"
        : "导出 TXT";
  const b = document.querySelector<HTMLButtonElement>("#format-json");
  if (b) b.hidden = kind !== "json" || !active;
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
    if (notify)
      toast(
        "无法格式化 JSON，已保留原文：" +
          (e instanceof Error ? e.message : String(e)),
      );
  }
}
const editingKeymap = window.quil
  ? defaultKeymap
  : defaultKeymap
      .filter((binding) => binding.mac !== "Ctrl-p")
      .map((binding) =>
        binding.mac === "Ctrl-f" ? { ...binding, shift: undefined } : binding,
      );

function createState(text: string, filename = name) {
  const normalized = text.replace(/\r\n?/g, "\n");
  return EditorState.create({
    doc: normalized,
    selection: { anchor: normalized.length },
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
      EditorState.transactionFilter.of((transaction) =>
        replacing && transaction.docChanged ? [] : transaction,
      ),
      languageConfig.of(languageExtensions(filename)),
      editorHighlighting,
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
        {
          key: "Mod-f",
          run: () => {
            findInDocument();
            return true;
          },
        },
        ...searchKeymap,

        ...editingKeymap,
        indentWithTab,
        {
          key: "Mod-b",
          run: () => {
            formatting.inline("bold");
            return true;
          },
        },
        {
          key: "Mod-i",
          run: () => {
            formatting.inline("italic");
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
          browserDraftPending = true;
          updateTitle();
          clearTimeout(draftTimer);
          draftTimer = window.setTimeout(saveDraft, 350);
          schedulePreview();
          if (outlineEntries.length) {
            pendingOutlineChanges =
              pendingOutlineChanges?.composeDesc(update.changes) ??
              update.changes.desc;
          }
          clearTimeout(outlineTimer);
          outlineTimer = window.setTimeout(updateOutline, 150);
        }
        if (
          !update.docChanged &&
          fileKind(name) === "markdown" &&
          currentMode() === "split" &&
          (searchPanelOpen(update.startState) !==
            searchPanelOpen(update.state) ||
            !getSearchQuery(update.startState).eq(getSearchQuery(update.state)))
        )
          queueMicrotask(highlightPreviewSearch);
        if (update.docChanged || update.selectionSet) {
          updateStatus();
          if (!update.docChanged) updateOutlineSelection();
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
function reportDraft(ok: boolean, exists = true) {
  $<HTMLDetailsElement>(".save-info").classList.toggle("failed", !ok);
  $(".save-info summary").textContent = ok ? "恢复记录" : "草稿恢复不可用";
  $("#save-status").textContent = !ok
    ? "草稿写入失败，请保留文件副本"
    : exists
      ? "草稿已保存在此设备"
      : "当前文档暂无恢复草稿";
}
function saveWebDraft() {
  if (!browserDraftPending) {
    reportDraft(true, browserDraftSaved);
    return true;
  }
  const ok = writeBrowserDraft({
    id: browserDraftId,
    updatedAt: Date.now(),
    text: view.state.doc.toString(),
    name,
    dirty,
    format: textFormat,
    mixedSource,
  });
  if (ok) {
    browserDraftPending = false;
    browserDraftSaved = true;
  }
  reportDraft(ok);
  return ok;
}
let pendingDraft: Draft | undefined;
let draftWrite: Promise<boolean> | undefined;
function saveDraft() {
  if (!active) return Promise.resolve(true);
  if (!window.quil) return Promise.resolve(saveWebDraft());
  pendingDraft = { text: view.state.doc.toString(), name, dirty, sessionId };
  if (!draftWrite) draftWrite = Promise.resolve().then(flushDrafts);
  return draftWrite;
}
async function flushDrafts() {
  let ok = true;
  try {
    while (pendingDraft) {
      const record = pendingDraft;
      pendingDraft = undefined;
      ok = await window.quil!.writeRecovery(record).catch(() => false);
      if (record.sessionId === sessionId && !pendingDraft) reportDraft(ok);
    }
    return ok;
  } finally {
    draftWrite = undefined;
  }
}
function persist() {
  if (!store("quil.settings", settings))
    toast("配置暂存于本次会话，本地存储不可用。");
}
function updateTitle() {
  $("#filename").textContent = active ? name : "未打开文档";
  $("#filename").dataset.dirty = String(active && dirty);
  $("#filename").title = active ? name : "";
  const status = $("#file-status");
  const message = !active
    ? ""
    : saveError
      ? window.quil
        ? "保存失败"
        : "下载失败"
      : dirty
        ? "未保存"
        : confirmedSave;
  if (status.textContent !== message) status.textContent = message;
  status.title = saveError;
  status.classList.toggle("failed", !!saveError);
  $("#save-retry").hidden = !active || !saveError;
  $("#save-copy").hidden = !window.quil || !active || !saveError;
  $("#document-name").textContent = name;
  document.title = `${name} — Quil`;
}
let diagnosedDocument: typeof view.state.doc | undefined;
let diagnostic: { message: string; position: number } | null = null;
function updateJsonStatus() {
  if (diagnosedDocument === view.state.doc) return;
  diagnosedDocument = view.state.doc;
  const status = $<HTMLButtonElement>("#format-status");
  const doc = view.state.doc;
  const error = doc.length > 4_000_000 ? null : jsonError(doc.toString());
  status.disabled = !error;
  diagnostic = null;
  if (!error) {
    $("#encoding-status").before(status);
    status.textContent =
      error === null ? "JSON · 文件过大，未校验" : "JSON · 有效";
    status.title = "";
    return;
  }
  let parsedPosition: number | undefined;
  syntaxTree(view.state).iterate({
    enter(node) {
      if (parsedPosition !== undefined) return false;
      if (node.type.isError) parsedPosition = node.from;
    },
  });
  const position = Math.min(
    doc.length,
    Number(/position (\d+)/i.exec(error)?.[1] ?? parsedPosition ?? doc.length),
  );
  const line = doc.lineAt(position);
  diagnostic = { message: error, position };
  status.textContent = `JSON · 语法有误 · ${line.number}:${position - line.from + 1}`;
  status.title = error + " · 点击定位";
  $("#format-json").after(status);
}
$("#format-status").onclick = () => {
  if (!diagnostic || fileKind(name) !== "json") return;
  view.dispatch({
    selection: { anchor: diagnostic.position },
    scrollIntoView: true,
  });
  view.focus();
  toast(diagnostic.message);
};
function updateStatus() {
  $("#encoding-status").textContent = [
    textFormat?.encoding || "UTF-8",
    textFormat?.mixed
      ? "混合换行"
      : textFormat?.newline === "\r\n"
        ? "CRLF"
        : textFormat?.newline === "\r"
          ? "CR"
          : "LF",
  ].join(" · ");
  if (fileKind(name) === "json") updateJsonStatus();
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
type OutlineHeading = ReturnType<typeof parsedMarkdown>["headings"][number];
const outlineEntries: {
  from: number;
  heading: OutlineHeading;
  button: HTMLButtonElement;
}[] = [];
let selectedHeading: HTMLButtonElement | undefined;
let pendingOutlineChanges: ChangeDesc | undefined;
function visitHeading(index: number) {
  let from = outlineEntries[index].from;
  if (pendingOutlineChanges) {
    from = view.state.doc.lineAt(pendingOutlineChanges.mapPos(from, 1)).from;
    updateOutline();
    if (!outlineEntries.some((entry) => entry.from === from)) return;
  }
  view.dispatch({
    selection: { anchor: from },
    effects: EditorView.scrollIntoView(from, { y: "start" }),
  });
  view.focus();
}
function updateOutline() {
  clearTimeout(outlineTimer);
  pendingOutlineChanges = undefined;
  const doc = view.state.doc;
  const enabled = active && fileKind(name) === "markdown";
  const headings = enabled ? parsedMarkdown(doc).headings : [];
  while (outlineEntries.length > headings.length)
    outlineEntries.pop()!.button.remove();
  const fragment = document.createDocumentFragment();
  headings.forEach((heading, index) => {
    const from = doc.line(heading.line).from;
    const old = outlineEntries[index];
    if (old) {
      old.from = from;
      if (
        old.heading.line === heading.line &&
        old.heading.text === heading.text &&
        old.heading.level === heading.level
      )
        return;
    }
    const button = old?.button ?? document.createElement("button");
    if (!old) {
      button.onclick = () => visitHeading(index);
      fragment.append(button);
    }
    if (old?.heading.text !== heading.text) button.textContent = heading.text;
    if (
      old?.heading.line !== heading.line ||
      old.heading.text !== heading.text
    ) {
      button.title = `第 ${heading.line} 行 · ${heading.text}`;
      button.dataset.line = String(heading.line);
    }
    if (old?.heading.level !== heading.level)
      button.style.paddingLeft = `${18 + (heading.level - 1) * 13}px`;
    outlineEntries[index] = { from, heading, button };
  });
  if (fragment.firstChild) $("#outline").append(fragment);
  const count = enabled ? String(headings.length) : "";
  if ($("#heading-count").textContent !== count)
    $("#heading-count").textContent = count;
  updateOutlineSelection();
  if (currentMode() === "source") releaseParsedMarkdown();
}
function updateOutlineSelection() {
  const head = view.state.selection.main.head;
  let low = 0,
    high = outlineEntries.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (outlineEntries[mid].from <= head) low = mid + 1;
    else high = mid;
  }
  const current = outlineEntries[low - 1]?.button;
  if (current === selectedHeading) return;
  selectedHeading?.removeAttribute("aria-current");
  current?.setAttribute("aria-current", "location");
  selectedHeading = current;
}
function showsPreview(mode = currentMode()) {
  return mode === "split" || (mode === "focus" && fileKind(name) === "html");
}
function schedulePreview() {
  clearTimeout(previewTimer);
  htmlPreview.cancel();
  if (!showsPreview() || !active) return;
  const large = view.state.doc.length > 500000;
  if (fileKind(name) === "markdown")
    $("#preview-label").textContent = large
      ? "大文档预览可能延迟"
      : "实时预览 · 只读";
  previewTimer = window.setTimeout(updatePreview, large ? 300 : 55);
}
function updatePreview() {
  if (!showsPreview() || !active) return;
  const preview = $("#preview");
  if (fileKind(name) === "html") {
    void htmlPreview.show(view.state.doc);
    return;
  }
  if (fileKind(name) !== "markdown") return;
  preview.querySelector("iframe")?.remove();
  patchPreview(preview, parsedMarkdown(view.state.doc).render());
  void Promise.all([renderDiagrams(preview), hydrateImages(preview)]).then(() =>
    scrollSync.refresh(),
  );
  scrollSync.refresh();
  highlightPreviewSearch();
}
function highlightPreviewSearch() {
  const preview = $("#preview");
  const marks = preview.querySelectorAll("mark.search-hit");
  for (const mark of marks) {
    mark.replaceWith(document.createTextNode(mark.textContent || ""));
  }
  if (marks.length) preview.normalize();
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
function setMode(mode: Mode) {
  if (!active) return;
  const kind = fileKind(name);
  const modes = availableModes();
  if (!modes.includes(mode)) mode = modes[0];
  if (view.composing) {
    queuedMode = mode;
    view.contentDOM.blur();
    return;
  }
  scrollSync.suspend();
  const epoch = ++modeEpoch;
  const anchor = sourcePosition(view);
  if (kind === "html") htmlMode = mode;
  else if (kind === "markdown") settings.mode = mode;
  $<HTMLSelectElement>("#compact-mode").value = mode;
  $("#workspace").dataset.mode = mode;
  view.dispatch({
    effects: [
      changeMode.of(kind === "html" && mode === "focus" ? "source" : mode),
      lineConfig.reconfigure(
        mode !== "focus" && settings.showLineNumbers ? lineNumbers() : [],
      ),
    ],
  });
  document
    .querySelectorAll<HTMLButtonElement>("button[data-mode]")
    .forEach((b) => {
      const selected = b.dataset.mode === mode;
      b.setAttribute("aria-checked", String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
  $("#sync-label").hidden = mode !== "split" || kind !== "markdown";
  $("#editor-label").hidden = mode === "focus";
  clearTimeout(previewTimer);
  if (showsPreview(mode)) updatePreview();
  else {
    htmlPreview.hide();
    if (mode === "source") releaseParsedMarkdown();
  }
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
      if (mode === "split" && kind === "markdown") scrollSync.refresh();
    });
  });
  persist();
}
function cycle() {
  const modes = availableModes();
  setMode(modes[(modes.indexOf(currentMode()) + 1) % modes.length]);
}
function applyLayout() {
  const navigationVisible = settings.navigation && !distractionFree;
  const sidebarVisible =
    (narrowWindow.matches ? narrowSidebar : settings.sidebar) &&
    !distractionFree;
  $("#app").classList.toggle("navigation-collapsed", !navigationVisible);
  $("#app").classList.toggle("distraction-free", distractionFree);
  $("#titlebar").hidden = !navigationVisible;
  $("#toolbar").hidden = !navigationVisible;
  $("#sidebar").hidden = !sidebarVisible;
  $("#sidebar-toggle").setAttribute("aria-expanded", String(sidebarVisible));
  const compactSidebar = $("#sidebar-compact-toggle");
  compactSidebar.hidden = navigationVisible || distractionFree;
  compactSidebar.textContent = sidebarVisible ? "收起侧边栏" : "展开侧边栏";
  compactSidebar.setAttribute("aria-expanded", String(sidebarVisible));
  $("#navigation-restore").hidden = navigationVisible || distractionFree;
  const toggle = $("#distraction-free");
  const slot = navigationVisible ? $("#pure-slot") : $(".layout-controls");
  if (toggle.parentElement !== slot) slot.append(toggle);
  toggle.textContent = distractionFree ? "退出纯享模式" : "纯享模式";
  toggle.setAttribute("aria-pressed", String(distractionFree));
  if (appliedNavigation !== navigationVisible) {
    appliedNavigation = navigationVisible;
    void window.quil?.setNavigationVisible(navigationVisible).catch(() => {});
  }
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
let saving = false;
async function save(saveAs = false, fromReplacement = false) {
  if (!active || saving || (replacing && !fromReplacement)) return false;
  saving = true;
  const snapshot = view.state.doc;
  try {
    if (window.quil) {
      const text = snapshot.toString();
      const template = document.createElement("template");
      if (saveAs && fileKind(name) === "markdown")
        template.innerHTML = renderMarkdown(text);
      const images =
        saveAs && fileKind(name) === "html"
          ? htmlResourceSources(text)
          : localImageSources(template.content);
      const result = await window.quil.save(
        text,
        saveAs,
        name,
        sessionId,
        images,
      );
      if (!result) return false;
      textFormat = result.format;
      const changedKind = fileKind(result.name) !== fileKind(name);
      name = result.name;
      if (!result.unchanged) {
        view.dispatch({
          effects: languageConfig.reconfigure(languageExtensions()),
        });
        configureFormat();
        resetAssets();
        if (changedKind) htmlPreview.reset();
        else htmlPreview.invalidateResources();
        setMode(currentMode());
        void hydrateImages(view.dom);
        void fileTree.refresh();
      }
    } else {
      const text = snapshot.toString();
      if (textFormat?.mixed && mixedSource?.replace(/\r\n?/g, "\n") !== text) {
        const ending =
          textFormat.newline === "\r\n"
            ? "CRLF"
            : textFormat.newline === "\r"
              ? "CR"
              : "LF";
        if (
          !confirm(
            `原文件包含混合换行。下载修改后的副本时，将统一使用 ${ending} 换行。是否继续？`,
          )
        )
          return false;
      }
      const kind = fileKind(name);
      const mime =
        kind === "html"
          ? "text/html"
          : kind === "json"
            ? "application/json"
            : kind === "markdown"
              ? "text/markdown"
              : "text/plain";
      download(encodeBrowserText(text, textFormat, mixedSource), name, mime);
      browserDraftPending ||= dirty;
    }
    clearDiskNotice();
    saveError = "";
    confirmedSave = window.quil ? "已保存" : "已请求下载";
    clearTimeout(confirmedTimer);
    confirmedTimer = window.setTimeout(() => {
      confirmedSave = "";
      updateTitle();
    }, 2600);
    dirty = view.state.doc !== snapshot;
    updateTitle();
    saveDraft();
    updateStatus();

    return !dirty;
  } catch (error) {
    failedSaveAs = saveAs;
    saveError = String(error);
    updateTitle();
    toast(`${window.quil ? "保存失败" : "下载失败"}：${saveError}`);
    return false;
  } finally {
    saving = false;
  }
}
let diskChange: DiskState | null = null;
let diskRequest = 0;
function clearDiskNotice() {
  diskRequest++;
  diskChange = null;
  $("#disk-notice").hidden = true;
  $<HTMLDialogElement>("#disk-diff").close();
}
function displayDiskChange(change: DiskState) {
  diskChange = change;
  const dialog = $<HTMLDialogElement>("#disk-diff");
  if (dialog.open) {
    if (change.kind === "changed") renderDiskDiff(change.text);
    else dialog.close();
  }
  $("#disk-notice").hidden = false;
  $("#disk-label").textContent =
    change.kind === "missing"
      ? "原文件已移动或删除，当前内容已保留。"
      : change.kind === "unreadable"
        ? "无法读取磁盘版本：" + change.message
        : "磁盘文件已更新，当前内容已保留。";
  $("#disk-compare").hidden = change.kind !== "changed";
}
async function checkDisk() {
  const desktop = window.quil,
    id = sessionId;
  if (!desktop?.diskState || !id || !active || saving || replacing || closing)
    return;
  const request = ++diskRequest;
  const current = () =>
    request === diskRequest &&
    sessionId === id &&
    active &&
    !saving &&
    !replacing &&
    !closing;
  try {
    const change = await desktop.diskState(id);
    if (!current()) return;
    if (!change) {
      clearDiskNotice();
      return;
    }
    if (change.kind !== "changed" || dirty || view.composing) {
      displayDiskChange(change);
      if (change.kind !== "changed" && !dirty) {
        dirty = true;
        updateTitle();
        void saveDraft();
      }
      return;
    }
    // Apply synchronously. A keystroke arriving during IPC must never be replaced.
    const old = view.state.doc;
    const text = displayText(change.text, name);
    const target = EditorText.of(text.split("\n"));
    const map = (pos: number) => {
      const line = old.lineAt(pos),
        dest = target.line(Math.min(line.number, target.lines));
      return dest.from + Math.min(pos - line.from, dest.length);
    };
    const selection = view.state.selection.main,
      scroll = view.scrollDOM.scrollTop;
    view.dispatch({
      changes: { from: 0, to: old.length, insert: target },
      selection: { anchor: map(selection.anchor), head: map(selection.head) },
      annotations: isolateHistory.of("full"),
      userEvent: "input.disk",
    });
    view.scrollDOM.scrollTop = scroll;
    textFormat = change.format;
    dirty = text !== change.text;
    confirmedSave = saveError = "";
    clearDiskNotice();
    updateTitle();
    updateStatus();
    const adopted = await desktop.adoptDisk(id, change.hash);
    if (id === sessionId && active) {
      if (!adopted) {
        dirty = true;
        updateTitle();
      }
      void saveDraft();
    }
  } catch (error) {
    if (current())
      displayDiskChange({ kind: "unreadable", message: String(error) });
  }
}
window.addEventListener("focus", () => void checkDisk());
$("#disk-copy").onclick = () => void save(true);
const showDiskDiff = setupDiskDiffDialog($<HTMLDialogElement>("#disk-diff"));
const renderDiskDiff = (text: string) =>
  showDiskDiff(view.state.doc.toString(), text);
$("#disk-compare").onclick = () => {
  if (diskChange?.kind !== "changed") return;
  renderDiskDiff(diskChange.text);
  $<HTMLDialogElement>("#disk-diff").showModal();
};
function download(text: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function replaceDocument(action: () => Promise<void>) {
  if (saving || replacing) {
    toast("请等待当前文件操作完成。");
    return false;
  }
  replacing = true;
  try {
    const allowed = window.quil
      ? await confirmReplacement(dirty, window.quil.confirmReplace, () =>
          save(false, true),
        )
      : (await saveDraft()) ||
        !dirty ||
        confirm("草稿无法写入。继续会离开当前未保存的内容，是否继续？");
    if (!allowed) return false;
    await action();
    return true;
  } catch (error) {
    toast(
      `文件操作失败：${error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : String(error)}`,
    );
    return false;
  } finally {
    replacing = false;
  }
}

function displayText(text: string, filename: string) {
  if (fileKind(filename) === "json") {
    try {
      return prettyJson(text);
    } catch {
      /* Keep invalid or over-budget JSON editable. */
    }
  }
  return text;
}
function prepareDocument(text: string, filename: string) {
  const displayed = displayText(text, filename);
  return {
    state: createState(displayed, filename),
    changed: displayed !== text,
  };
}

async function activateDocument(doc: OpenedDocument) {
  const prepared = prepareDocument(doc.text, doc.name);
  await window.quil!.activate(doc.sessionId);
  sessionId = doc.sessionId;
  textFormat = doc.format;
  locationReloadDocument(doc.text, doc.name, prepared);
}

// Opening a document starts new history. Mode changes keep the existing state.
function locationReloadDocument(
  text: string,
  filename: string,
  prepared = prepareDocument(text, filename),
  recovered?: BrowserDraft,
) {
  resetAssets();
  setRemoteImages(false);
  $<HTMLInputElement>("#remote-images").checked = false;
  clearTimeout(draftTimer);
  active = true;
  clearDiskNotice();
  confirmedSave = saveError = "";
  dirty = prepared.changed;
  if (!window.quil) {
    // A restored snapshot gets a fresh writer so two tabs can edit it safely.
    browserDraftId = newBrowserDraftId();
    browserDraftPending = !recovered;
    browserDraftSaved = !!recovered;
    rememberBrowserDraft(recovered?.id ?? "");
  }
  name = filename;
  htmlMode = "split";
  htmlPreview.reset();
  view.setState(prepared.state);
  $("#empty").hidden = true;
  document
    .querySelectorAll<HTMLButtonElement>(
      "button[data-mode],button[data-format],#save,#search,#export-md,#export-html,#print,#cycle",
    )
    .forEach((b) => (b.disabled = false));
  locked = false;
  $<HTMLInputElement>("#readonly").checked = false;
  configureFormat();
  setMode(currentMode());
  updateTitle();
  updateOutline();
  updateStatus();
  saveDraft();
  view.focus();
}
async function open(encoding?: string) {
  if (!window.quil) {
    $("#file-input").click();
    return;
  }
  await replaceDocument(async () => {
    const doc = await window.quil!.open(encoding);
    if (doc) await activateDocument(doc);
  });
}
async function newDocument() {
  await replaceDocument(async () => {
    sessionId = await window.quil?.reset();
    clearDiskNotice();
    textFormat = undefined;
    mixedSource = undefined;
    locationReloadDocument("", "未命名.md");
  });
}
function fillOutput(root: HTMLElement) {
  const text = view.state.doc.toString();
  root.innerHTML =
    fileKind(name) === "markdown" ? renderMarkdown(text) : plainHtml(text);
}
async function renderOutput(root: HTMLElement) {
  fillOutput(root);
  const [, issues] = await Promise.all([
    renderDiagrams(root),
    hydrateImages(root),
  ]);
  if (!issues.length) return true;
  const names = issues.slice(0, 5).join("\n");
  return confirm(
    `有 ${issues.length} 张图片未加载，将以占位内容输出。是否继续？\n${names}`,
  );
}
async function exportFile(extension: string) {
  if (!active) return;
  const text = view.state.doc.toString();
  if (extension === "md" && fileKind(name) !== "markdown") {
    if (!window.quil) {
      await save();
      return;
    }
    download(
      text,
      name,
      fileKind(name) === "json" ? "application/json" : "text/plain",
    );
    return;
  }
  try {
    let content = text;
    if (extension === "html") {
      const exportRoot = document.createElement("div");
      exportRoot.hidden = true;
      document.body.append(exportRoot);
      try {
        if (!(await renderOutput(exportRoot))) return;
        for (const formula of exportRoot.querySelectorAll(".katex")) {
          const math = formula.querySelector("math");
          if (math) formula.replaceWith(math.cloneNode(true));
        }
        content = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'"><title>Quil 文档</title><style>:root{color-scheme:light;background:#fff}body{max-width:780px;margin:60px auto;padding:0 24px;font:17px/1.8 system-ui;color:#30342f}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px}pre{white-space:pre-wrap;background:#f4f4f2;padding:20px}img{max-width:100%}</style><body>${exportRoot.innerHTML}</body></html>`;
      } finally {
        exportRoot.remove();
      }
    }
    if (window.quil) {
      if (!(await window.quil.exportFile(content, extension))) return;
    } else {
      download(
        content,
        name.replace(/\.[^.]+$/, "") + "." + extension,
        extension === "html" ? "text/html" : "text/markdown",
      );
    }
    toast("导出完成");
  } catch (e) {
    toast(`导出失败：${String(e)}`);
  }
}

function readImageFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("无法读取图片文件"));
    reader.readAsDataURL(file);
  });
}
function acceptImages(files: FileList | undefined, event: Event) {
  if (
    !active ||
    locked ||
    replacing ||
    saving ||
    fileKind(name) !== "markdown" ||
    !files?.length
  )
    return false;
  const images = [...files].filter((f) =>
    ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(f.type),
  );
  if (!images.length) return false;
  event.preventDefault();
  if (
    images.length > 20 ||
    images.some((file) => file.size > 5 * 1024 * 1024)
  ) {
    toast("每次最多插入 20 张图片，每张不超过 5 MB。");
    return true;
  }
  void insertImages(images);
  return true;
}
async function insertImages(images: File[]) {
  const state = view.state;
  const id = sessionId;
  let token: string | undefined;
  let inserted = false;
  const stillCurrent = () =>
    active &&
    !locked &&
    !replacing &&
    !saving &&
    id === sessionId &&
    state.doc === view.state.doc &&
    state.selection.eq(view.state.selection);
  try {
    const data = await Promise.all(images.map(readImageFile));
    if (!stillCurrent()) throw Error("文档已变化，请重新插入");
    let sources = data;
    if (window.quil) {
      const result = await window.quil.importImages(data, id);
      token = result.token;
      sources = result.sources;
    }
    if (!stillCurrent()) throw Error("文档已变化，请重新插入");
    view.dispatch(
      view.state.replaceSelection(
        images
          .map(
            (file, i) =>
              `![${file.name.replace(/[\[\]\\]/g, "")}](${sources[i]})`,
          )
          .join("\n"),
      ),
    );
    inserted = true;
  } catch (error) {
    toast(`图片插入失败：${String(error)}`);
  } finally {
    if (token) await window.quil?.finishImages(token, inserted).catch(() => {});
  }
}
const scrollSync = setupScrollSync(
  view,
  $("#preview"),
  () =>
    fileKind(name) === "markdown" &&
    currentMode() === "split" &&
    settings.syncScroll,
);
const kinds = $<HTMLSelectElement>("#file-kind");
kinds.onchange = async () => {
  const kind = kinds.value;
  kinds.value = fileKind(name);
  if (!active || locked || saving || replacing || kind === fileKind(name))
    return;
  replacing = true;
  try {
    sessionId = await window.quil?.reset();
    clearDiskNotice();
    textFormat = undefined;
    mixedSource = undefined;
    browserDraftPending = true;
    name =
      name.replace(/\.[^.]+$/, "") +
      ({ markdown: ".md", text: ".txt", json: ".json", html: ".html" }[kind] ||
        ".md");
    dirty = true;
    htmlMode = "split";
    htmlPreview.reset();
    resetAssets();
    view.dispatch({
      effects: languageConfig.reconfigure(languageExtensions()),
    });
    configureFormat();
    setMode(currentMode());
    updateTitle();
    updateOutline();
    updateStatus();
    saveDraft();
  } catch (error) {
    toast(`格式切换失败：${String(error)}`);
  } finally {
    replacing = false;
  }
};
$("#format-json").onclick = () => formatJsonDocument();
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
  (entry) =>
    replaceDocument(async () => {
      await activateDocument(await window.quil!.openWorkspaceFile(entry.path));
    }),
  toast,
  () => {
    hasWorkspace = true;
    updateSidebar();
  },
);
const picker = createPicker(toast);
$("#find-drafts").hidden = !!window.quil;
$("#find-drafts").onclick = () => {
  if (window.quil) return;
  if (active && browserDraftPending) void saveDraft();
  picker.open("找回草稿", "按文件名查找", async (query) => {
    const drafts = filterByWords(browserDrafts(), query, (draft) => draft.name);
    return {
      items: drafts.map((draft) => ({
        title: draft.name,
        detail: draft.updatedAt
          ? new Date(draft.updatedAt).toLocaleString()
          : "旧版草稿",
        run: () =>
          replaceDocument(async () => {
            textFormat = draft.format;
            mixedSource = draft.mixedSource;
            locationReloadDocument(
              draft.text,
              draft.name,
              {
                state: createState(draft.text, draft.name),
                changed: draft.dirty ?? true,
              },
              draft,
            );
          }),
      })),
      status: drafts.length ? `${drafts.length} 份草稿` : "没有可找回的草稿",
    };
  });
};

const cancelWorkspaceScan = () => {
  void window.quil?.cancelWorkspaceScan().catch(() => {});
};
async function openSearchHit(hit: SearchHit) {
  const opened = await replaceDocument(async () => {
    const doc = await window.quil!.openWorkspaceFile(hit.path);
    await activateDocument(doc);
    if (hit.query) {
      const range = locateHit(
        doc.text,
        view.state.doc.toString(),
        doc.version,
        hit,
      );
      if (!range) {
        toast("无法唯一确认原搜索位置，请重新搜索。");
        return;
      }
      if (fileKind(name) === "html") setMode("split");
      view.dispatch({
        selection: { anchor: range.from, head: range.to },
        effects: EditorView.scrollIntoView(range.from, { y: "center" }),
      });
      view.focus();
    }
  });
  if (opened) await fileTree.select(hit.path);
}
function workspaceNotice(result: WorkspaceResults) {
  return `${result.limited ? " · 已达扫描/结果上限，结果可能不完整" : ""}${result.skipped ? ` · 已跳过 ${result.skipped} 个过大、编码不支持或无法读取的项目` : ""}`;
}
function quickOpen() {
  if (!window.quil) {
    toast("快速打开工作区文件需在桌面版使用。");
    return;
  }
  let index: Promise<WorkspaceResults> | undefined;
  picker.open(
    "快速打开",
    "搜索文件名或相对路径，空格分隔关键词",
    async (query) => {
      const result = await (index ??= window.quil!.scanWorkspace({
        kind: "files",
      }));
      const matches = filterByWords(result.items, query, (entry) => entry.path);
      return {
        items: matches.slice(0, 100).map((entry) => ({
          title: entry.name,
          detail: entry.path,
          run: () => openSearchHit(entry),
        })),
        status: `${matches.length ? `找到 ${matches.length} 个文件${matches.length > 100 ? "，显示前 100 个，请继续输入以缩小范围" : ""}` : "没有匹配文件"}${workspaceNotice(result)}`,
      };
    },
    cancelWorkspaceScan,
  );
}
function searchWorkspace() {
  if (!window.quil) {
    toast("工作区全文搜索需在桌面版使用。");
    return;
  }
  picker.open(
    "搜索工作区",
    "输入文本（忽略大小写，按字面搜索）",
    async (query) => {
      if (!query.trim())
        return {
          items: [],
          status:
            "搜索工作区磁盘上的 MD / TXT / JSON / HTML；未保存修改不会出现在结果中。",
        };
      const result = await window.quil!.scanWorkspace({
        kind: "content",
        query,
      });
      return {
        items: result.items.map((hit) => ({
          title: `${hit.path}:${hit.line}:${hit.column}`,
          detail: hit.excerpt,
          run: () => openSearchHit(hit),
        })),
        status: `找到 ${result.items.length} 处匹配 · 已扫描 ${result.scanned} 个文件 · 仅磁盘内容${workspaceNotice(result)}`,
      };
    },
    cancelWorkspaceScan,
  );
}
function commandPalette() {
  const actions: (PickerItem & { keywords?: string })[] = [
    { title: "打开文件", detail: "Cmd/Ctrl+O", run: () => open() },
    { title: "新建文档", detail: "Cmd/Ctrl+N", run: newDocument },
    { title: "切换侧边栏", run: toggleSidebar },
    {
      title: settings.navigation ? "收起顶部导航" : "展开顶部导航",
      run: () => setNavigation(!settings.navigation),
    },
    {
      title: distractionFree ? "退出纯享模式" : "进入纯享模式",
      detail: "Cmd/Ctrl+Shift+Enter",
      run: toggleDistractionFree,
    },
    {
      title: "教学文档",
      keywords: "help",
      run: () =>
        document.querySelector<HTMLButtonElement>(".help-menu button")!.click(),
    },
  ];
  if (window.quil) {
    actions.push(
      {
        title: "快速打开",
        detail: "Cmd/Ctrl+P · 搜索工作区文件名",
        keywords: "open file",
        run: quickOpen,
      },
      {
        title: "搜索工作区",
        detail: "Cmd/Ctrl+Shift+F · 搜索磁盘文件内容",
        keywords: "search find",
        run: searchWorkspace,
      },
      { title: "打开文件夹", run: () => $("#open-folder").click() },
    );
    if (active)
      actions.push(
        { title: "保存文档", detail: "Cmd/Ctrl+S", run: () => save() },
        { title: "另存为", detail: "Cmd/Ctrl+Shift+S", run: () => save(true) },
      );
  } else {
    actions.push({ title: "找回草稿", run: () => $("#find-drafts").click() });
    if (active)
      actions.push({
        title: "下载副本",
        detail: "Cmd/Ctrl+S",
        run: () => save(),
      });
  }
  if (active)
    actions.push(
      {
        title: "查找与替换",
        detail: "Cmd/Ctrl+F · 当前文档",
        run: findInDocument,
      },
      ...availableModes().map((mode) => ({
        title: modeLabel(mode) + "模式",
        run: () => setMode(mode),
      })),
    );
  if (active && !locked && fileKind(name) === "json")
    actions.push({ title: "格式化 JSON", run: () => formatJsonDocument() });
  picker.open("命令面板", "搜索操作名称", async (query) => {
    const matches = filterByWords(
      actions,
      query,
      (action) =>
        `${action.title} ${action.detail || ""} ${action.keywords || ""}`,
    );
    return {
      items: matches,
      status: matches.length ? `${matches.length} 个可用操作` : "没有匹配操作",
    };
  });
}
$("#quick-open").onclick = quickOpen;
$("#workspace-search").onclick = searchWorkspace;
$("#command-palette").onclick = commandPalette;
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
  "button[data-mode]",
)) {
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => setMode(button.dataset.mode as Mode);
  button.onkeydown = (event) => {
    if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      const modes = availableModes();
      setMode(
        modes[
          (modes.indexOf(currentMode()) +
            (event.key === "ArrowRight" ? 1 : modes.length - 1)) %
            modes.length
        ],
      );
      $<HTMLButtonElement>(`[data-mode="${currentMode()}"]`).focus();
    }
  };
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "button[data-format]",
)) {
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => formatting.inline(button.dataset.format!);
}
$("#new").onclick = newDocument;
$("#empty-new").onclick = newDocument;
$("#open").onclick = () => void open();
$("#empty-open").onclick = () => void open();
$("#save").onclick = () => void save();
function findInDocument() {
  if (!active || view.composing || document.querySelector("dialog[open]"))
    return;
  if (fileKind(name) === "html" && currentMode() === "focus") setMode("split");
  openSearchPanel(view);
}
$("#search").onclick = findInDocument;
function toggleSidebar() {
  if (narrowWindow.matches) narrowSidebar = !narrowSidebar;
  else settings.sidebar = !settings.sidebar;
  applyLayout();
  persist();
}
function setNavigation(visible: boolean) {
  settings.navigation = visible;
  showSettings(false);
  applyLayout();
  persist();
  $(visible ? "#more" : "#navigation-restore").focus();
}
function toggleDistractionFree() {
  distractionFree = !distractionFree;
  showSettings(false);
  applyLayout();
  if (
    active &&
    !$("#editor-pane").hidden &&
    !(fileKind(name) === "html" && currentMode() === "focus")
  )
    view.focus();
  else $("#distraction-free").focus();
}
$("#save-retry").onclick = () => void save(failedSaveAs);
$("#save-copy").onclick = () => void save(true);
$("#side-files").onclick = () => {
  settings.outlineSidebar = false;
  updateSidebar();
  persist();
};
$("#side-outline").onclick = () => {
  settings.outlineSidebar = true;
  updateSidebar();
  persist();
};
$<HTMLSelectElement>("#compact-mode").onchange = (event) =>
  setMode((event.target as HTMLSelectElement).value as Mode);
// Move controls with their listeners and selection state intact when the window changes width.
const movableTools = ["md-tools", "file-kind", "sync-label", "help"].map(
  (id) => {
    const element = $("#" + id),
      anchor = document.createComment(id);
    element.before(anchor);
    return { element, anchor };
  },
);
function resizeToolbar() {
  showSettings(false);
  for (const { element, anchor } of movableTools) {
    if (compactToolbar.matches) $("#compact-tools").append(element);
    else anchor.after(element);
  }
  applyLayout();
}
compactToolbar.addEventListener("change", resizeToolbar);
narrowWindow.addEventListener("change", applyLayout);
resizeToolbar();
$("#sidebar-toggle").onclick = toggleSidebar;
$("#sidebar-compact-toggle").onclick = toggleSidebar;
$("#navigation-collapse").onclick = () => setNavigation(false);
$("#navigation-restore").onclick = () => setNavigation(true);
$("#distraction-free").onclick = toggleDistractionFree;
$("#preview-pause").onclick = () => void htmlPreview.toggle(view.state.doc);
$("#preview-refresh").onclick = () =>
  void htmlPreview.show(view.state.doc, true);
function showSettings(open: boolean) {
  const menu = $("#menu");
  menu.hidden = !open;
  if (open) {
    const top = $("#toolbar").getBoundingClientRect().bottom;
    menu.style.top = top + "px";
    menu.style.maxHeight = `calc(100dvh - ${top + 8}px)`;
  }
  $("#more").setAttribute("aria-expanded", String(open));
}
document.addEventListener("pointerdown", (event) => {
  if (
    !$("#menu").hidden &&
    event.target instanceof Element &&
    !event.target.closest("#menu, #more, .format-menu, .help-menu")
  ) {
    showSettings(false);
  }
});
$("#more").onclick = () => {
  showSettings($("#menu").hidden);
};
$("#cycle").onclick = cycle;
$("#export-md").onclick = () => void exportFile("md");
$("#export-html").onclick = () => void exportFile("html");
$("#save-as").onclick = () => void save(true);
$<HTMLInputElement>("#remote-images").onchange = (event) => {
  setRemoteImages((event.target as HTMLInputElement).checked);
  void hydrateImages(view.dom);
  void hydrateImages($("#preview"));
};
if (!window.quil) {
  let browserPrint: HTMLElement | undefined;
  window.addEventListener("beforeprint", () => {
    if (!active || document.querySelector("#print-content")) return;
    browserPrint = document.createElement("article");
    browserPrint.id = "print-content";
    browserPrint.className = "prose";
    fillOutput(browserPrint);
    document.body.append(browserPrint);
  });
  window.addEventListener("afterprint", () => {
    browserPrint?.remove();
    browserPrint = undefined;
  });
}
$("#print").onclick = async () => {
  if (!active) return;
  const article = document.createElement("article");
  article.id = "print-content";
  article.className = "prose";
  document.body.append(article);
  try {
    if (await renderOutput(article)) window.print();
  } catch (error) {
    toast(`打印失败：${String(error)}`);
  } finally {
    article.remove();
  }
};
$("#close").onclick = async () => {
  await replaceDocument(async () => {
    sessionId = await window.quil?.reset();
    active = false;
    clearDiskNotice();
    confirmedSave = saveError = "";
    configureFormat();
    clearTimeout(draftTimer);
    clearTimeout(previewTimer);
    htmlPreview.reset();
    $("#empty").hidden = false;
    $("#workspace").dataset.mode = "empty";
    showSettings(false);
    document
      .querySelectorAll<HTMLButtonElement>(
        "button[data-mode],button[data-format],#save,#search,#export-md,#export-html,#print,#cycle",
      )
      .forEach((b) => (b.disabled = true));
    clearTimeout(outlineTimer);
    updateOutline();
    updateTitle();
    if (!window.quil) rememberBrowserDraft("");
    else {
      try {
        localStorage.removeItem("quil.draft");
      } catch {}
    }
  });
};
$<HTMLInputElement>("#file-input").onchange = async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  await replaceDocument(async () => {
    const opened = readBrowserText(new Uint8Array(await file.arrayBuffer()));
    textFormat = opened.format;
    mixedSource = opened.mixedSource;
    locationReloadDocument(opened.text, file.name);
  });
};
for (const { id } of themeOptions) {
  const choice = $<HTMLInputElement>(`input[name="theme"][value="${id}"]`);
  choice.onchange = () => {
    if (!choice.checked) return;
    settings.theme = id;
    document.documentElement.dataset.theme = id;
    if (id === "glass") mountGlassEffects();
    persist();
  };
}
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
    if (key === "showLineNumbers") setMode(currentMode());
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
  if (event.defaultPrevented || event.isComposing || view.composing) return;
  if (document.querySelector("dialog[open]")) return;
  if (event.key === "Escape") {
    if (!$("#menu").hidden) {
      showSettings(false);
      $("#more").focus();
    } else if (distractionFree && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      toggleDistractionFree();
    }
  }
  if (!(event.metaKey || event.ctrlKey)) return;
  const key = event.key.toLowerCase();
  if (key === "enter" && event.shiftKey) {
    event.preventDefault();
    if (!event.repeat && !document.querySelector("dialog[open]"))
      toggleDistractionFree();
  } else if (key === "p" && !event.shiftKey && window.quil) {
    event.preventDefault();
    quickOpen();
  } else if (key === "k" && !event.shiftKey) {
    event.preventDefault();
    commandPalette();
  } else if (key === "f" && !event.shiftKey) {
    event.preventDefault();
    findInDocument();
  } else if (key === "f" && event.shiftKey && window.quil) {
    event.preventDefault();
    searchWorkspace();
  } else if (key === "p" && event.shiftKey) {
    event.preventDefault();
    cycle();
  } else if (key === "s" && (window.quil || !event.shiftKey)) {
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
let closing = false;
window.addEventListener("pagehide", (event) => {
  if (window.quil || !active) return;
  saveWebDraft();
  if (!event.persisted) handoffBrowserDraft(browserDraftId);
});
window.addEventListener("beforeunload", () => {
  if (!closing) void saveDraft();
});
async function closeWindow() {
  const desktop = window.quil!;
  if (closing) return;
  if (saving || replacing) {
    toast("请等待当前文件操作完成后再关闭。");
    return;
  }
  closing = true;
  replacing = true;
  clearTimeout(draftTimer);
  try {
    if (!(await saveDraft()) && dirty) {
      const choice = await desktop.confirmClose();
      if (
        choice !== 2 &&
        !((choice === 0 || choice === 1) && (await save(choice === 1, true)))
      ) {
        replacing = closing = false;
        return;
      }
    }
    await desktop.closeReady();
  } catch (error) {
    replacing = closing = false;
    toast(`关闭失败：${String(error)}`);
  }
}
window.quil?.onCommand(async (command) => {
  if (command === "flush-close") {
    await closeWindow();
    return;
  }
  if (document.querySelector("dialog[open]")) return;
  if (command === "quick-open") quickOpen();
  if (command === "workspace-search") searchWorkspace();
  if (command === "command-palette") commandPalette();
  if (command === "save") void save();
  if (command === "save-as") void save(true);
  if (command === "open-legacy") void open("GB18030");
  if (command === "open") void open();
  if (command === "new") newDocument();
  if (command === "cycle") cycle();
  if (command === "distraction-free") toggleDistractionFree();
  if (command === "about") await window.quil!.about();
  if (command === "undo") undo(view);
  if (command === "redo") redo(view);
});
configureFormat();
updateTitle();
updateStatus();
updateOutline();
applyLayout();
setMode(currentMode());
saveDraft();
void checkDisk();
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
