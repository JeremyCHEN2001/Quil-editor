import type { Text } from "@codemirror/state";
import { renderHtmlPreview } from "./html-preview";

export function createHtmlPreviewPane(
  host: HTMLElement,
  pauseButton: HTMLButtonElement,
  status: HTMLElement,
  readImage: (path: string) => Promise<string | undefined>,
  readStyle: (path: string) => Promise<string | undefined>,
  onEscape: () => void,
  onFind: () => void,
) {
  let revision = 0;
  let rendered: Text | undefined;
  let resourcesChanged = false;
  let paused = false;
  let frameId = 0;
  let position = { x: 0, y: 0 };
  window.addEventListener("message", (event) => {
    const frame = host.querySelector("iframe");
    const data = event.data;
    if (
      !frame ||
      event.source !== frame.contentWindow ||
      event.origin !== "null" ||
      data?.id !== frameId
    )
      return;
    if (data.type === "quil-preview-find") onFind();
    if (data.type === "quil-preview-escape") onEscape();
    if (
      data.type === "quil-preview-scroll" &&
      Number.isFinite(data.x) &&
      Number.isFinite(data.y)
    )
      position = { x: data.x, y: data.y };
  });
  const cancel = () => {
    revision++;
  };
  const large = (doc: Text) => doc.length > 2_000_000;

  function describe(doc: Text) {
    pauseButton.textContent = paused ? "恢复自动刷新" : "暂停自动刷新";
    pauseButton.setAttribute("aria-pressed", String(paused));
    pauseButton.hidden = large(doc);
    status.textContent = large(doc)
      ? "大文档 · 手动刷新"
      : paused && rendered !== doc
        ? "已暂停 · 有未预览修改"
        : paused
          ? "已暂停"
          : "静态预览";
  }

  async function show(doc: Text, manual = false) {
    describe(doc);
    if (
      !manual &&
      (paused || large(doc) || (rendered === doc && !resourcesChanged))
    )
      return;
    const request = ++revision;
    const isCurrent = () => request === revision;
    status.textContent = "预览更新中…";
    try {
      const content = await renderHtmlPreview(
        doc.toString(),
        readImage,
        readStyle,
        isCurrent,
        { id: request, ...position },
      );
      if (!isCurrent() || content === undefined) return;
      let frame = host.querySelector<HTMLIFrameElement>("iframe");
      if (!frame) {
        frame = document.createElement("iframe");
        frame.title = "HTML 静态预览";
        frame.setAttribute("sandbox", "allow-scripts");
        host.replaceChildren(frame);
      }
      frameId = request;
      frame.srcdoc = content;
      rendered = doc;
      resourcesChanged = false;
      describe(doc);
    } catch {
      if (isCurrent()) status.textContent = "预览更新失败";
    }
  }

  return {
    show,
    cancel,
    invalidateResources() {
      cancel();
      // A save may rebind relative assets, not discard the paused frame.
      resourcesChanged = true;
    },
    hide() {
      cancel();
      if (paused && rendered) return;
      rendered = undefined;
      host.replaceChildren();
    },
    reset() {
      cancel();
      host.replaceChildren();
      rendered = undefined;
      resourcesChanged = false;
      paused = false;
      position = { x: 0, y: 0 };
    },
    toggle(doc: Text) {
      paused = !paused;
      if (paused) cancel();
      return show(doc);
    },
  };
}
