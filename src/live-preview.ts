import { isolateHistory } from "@codemirror/commands";
import { StateField, StateEffect } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { parsedMarkdown, renderDiagrams } from "./markdown";
import { hydrateImages } from "./assets";
export type Mode = "focus" | "split" | "source";
export const changeMode = StateEffect.define<Mode>();
export const modeField = StateField.define<Mode>({
  create: () => "focus",
  update: (value, tr) =>
    (tr.effects.find((e) => e.is(changeMode))?.value as Mode) ?? value,
});
class TaskBox extends WidgetType {
  constructor(
    readonly pos: number,
    readonly checked: boolean,
    readonly locked: boolean,
  ) {
    super();
  }
  eq(other: TaskBox) {
    return (
      this.pos === other.pos &&
      this.checked === other.checked &&
      this.locked === other.locked
    );
  }
  toDOM(view: EditorView) {
    const box = document.createElement("button");
    box.type = "button";
    box.dataset.taskControl = String(this.pos);
    box.className = "task-box";
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.checked));
    box.setAttribute("aria-label", "任务完成状态");
    box.disabled = this.locked;
    let startX = 0,
      startY = 0,
      drag = false;
    box.onpointerdown = (e) => {
      startX = e.clientX;
      startY = e.clientY;
      drag = false;
    };
    box.onpointermove = (e) => {
      if (e.buttons && Math.hypot(e.clientX - startX, e.clientY - startY) > 4)
        drag = true;
    };
    box.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    box.onclick = (e) => {
      e.stopPropagation();
      if (
        view.state.readOnly ||
        (e.detail &&
          (drag || Math.hypot(e.clientX - startX, e.clientY - startY) > 4))
      )
        return;
      const current = view.state.doc.sliceString(this.pos - 1, this.pos + 2);
      if (!/^\[[ xX]\]$/.test(current)) return;
      view.dispatch({
        changes: {
          from: this.pos,
          to: this.pos + 1,
          insert: current === "[ ]" ? "x" : " ",
        },
        annotations: isolateHistory.of("full"),
        userEvent: "input.task",
      });
      if (e.detail === 0)
        view.dom
          .querySelector<HTMLButtonElement>(`[data-task-control="${this.pos}"]`)
          ?.focus({ preventScroll: true });
    };
    return box;
  }
}
class RenderedBlock extends WidgetType {
  constructor(
    readonly text: string,
    readonly from: number,
    readonly references: string,
    readonly tasks: number[],
    readonly locked: boolean,
    readonly render: () => string,
  ) {
    super();
  }
  eq(other: RenderedBlock) {
    return (
      other.text === this.text &&
      other.from === this.from &&
      other.locked === this.locked &&
      other.references === this.references
    );
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "live-block prose";
    el.innerHTML = this.render();
    const positions = new Set(this.tasks);
    for (const marker of el.querySelectorAll<HTMLElement>("[data-task-pos]")) {
      const pos = Number(marker.dataset.taskPos);
      if (positions.has(pos))
        marker.replaceWith(
          new TaskBox(
            pos,
            view.state.doc.sliceString(pos, pos + 1) !== " ",
            this.locked,
          ).toDOM(view),
        );
    }
    textPositions.set(el, (caret) => this.sourcePosition(el, caret));
    el.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      const target = event.target as Element;
      if (target.closest(".object-edit,.task-box")) return;
      event.preventDefault();
      if (target.closest("table,img")) {
        this.requestObject(el, target);
        return;
      }
      selectRenderedText(view, event);
    });
    if (el.querySelector("table,img")) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "object-edit";
      button.textContent = el.querySelector("table") ? "编辑表格" : "编辑图片";
      button.onclick = () => this.requestObject(el, button);
      el.append(button);
    }
    queueMicrotask(() => {
      void renderDiagrams(el);
      void hydrateImages(el);
    });
    return el;
  }
  sourcePosition(el: HTMLElement, caret: Range) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let scan = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent || "";
      const at = this.text.indexOf(text, scan);
      if (at < 0) continue;
      if (node === caret.startContainer)
        return this.from + at + Math.min(caret.startOffset, text.length);
      scan = at + text.length;
    }
    return this.from + scan;
  }
  requestObject(el: HTMLElement, target: Element) {
    el.dispatchEvent(
      new CustomEvent("quil-object", {
        bubbles: true,
        detail: {
          kind:
            target.closest("table") ||
            (!target.closest("img") && el.querySelector("table"))
              ? "table"
              : "image",
          from: this.from,
          to: this.from + this.text.length,
          imageIndex: Math.max(
            0,
            [...el.querySelectorAll("img")].indexOf(target.closest("img")!),
          ),
        },
      }),
    );
  }
  ignoreEvent(event: Event) {
    return (
      (event.target instanceof Element &&
        !!event.target.closest(".task-box")) ||
      event.type === "mousedown"
    );
  }
}
const textPositions = new WeakMap<Element, (caret: Range) => number>();
function pointAt(view: EditorView, event: MouseEvent) {
  const { clientX: x, clientY: y } = event;
  const caret = view.dom.ownerDocument.caretRangeFromPoint(x, y);
  const container = caret?.startContainer;
  const widget = (
    container instanceof Element ? container : container?.parentElement
  )?.closest(".live-block");
  const mapper = widget && textPositions.get(widget);
  if (caret && mapper && view.contentDOM.contains(widget))
    return { position: mapper(caret), caret };
  return { position: view.posAtCoords({ x, y }, false), caret };
}

function selectRenderedText(view: EditorView, start: MouseEvent) {
  const initial = pointAt(view, start);
  const anchor = start.shiftKey
    ? view.state.selection.main.anchor
    : initial.position;
  if (anchor === null) return;
  const source = view.state.doc;
  const signal = new AbortController();
  const win = view.dom.ownerDocument.defaultView!;
  const clear = () => {
    CSS.highlights?.delete("quil-focus-drag");
    signal.abort();
  };
  win.addEventListener("blur", clear, { once: true, signal: signal.signal });
  win.addEventListener(
    "mousemove",
    (event) => {
      const end = pointAt(view, event);
      if (
        end.position === null ||
        !initial.caret ||
        !end.caret ||
        !view.contentDOM.contains(end.caret.startContainer)
      )
        return;
      const backward =
        initial.position !== null && end.position < initial.position;
      const range = (backward ? end.caret : initial.caret).cloneRange();
      const last = backward ? initial.caret : end.caret;
      range.setEnd(last.startContainer, last.startOffset);
      CSS.highlights?.set("quil-focus-drag", new Highlight(range));
    },
    { signal: signal.signal },
  );
  win.addEventListener(
    "mouseup",
    (event) => {
      const end = pointAt(view, event);
      clear();
      if (view.state.doc !== source || view.state.field(modeField) !== "focus")
        return;
      view.focus();
      view.dispatch({
        selection: { anchor, head: end.position ?? anchor },
        userEvent: "select.pointer",
      });
    },
    { once: true, signal: signal.signal },
  );
}

const strongMark = Decoration.mark({ class: "focus-strong" });
const hiddenMarker = Decoration.replace({});
export const livePreview = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.state.field(modeField) !== "focus") return Decoration.none;
    if (
      tr.startState.readOnly === tr.state.readOnly &&
      !tr.docChanged &&
      !tr.selection &&
      !tr.effects.some((e) => e.is(changeMode))
    )
      return value;
    const doc = tr.state.doc,
      selection = tr.state.selection;
    const ranges = [];
    const { blocks, references } = parsedMarkdown(doc);
    for (const block of blocks) {
      const from = doc.line(Math.min(block.fromLine + 1, doc.lines)).from,
        to =
          block.toLine < doc.lines
            ? doc.line(block.toLine + 1).from
            : doc.length;
      if (to <= from) continue;
      const isEditing = selection.ranges.some(
        (r) =>
          r.to >= from && (r.from < to || (to === doc.length && r.from === to)),
      );
      if (isEditing) {
        for (const pos of block.tasks) {
          ranges.push(
            Decoration.replace({
              widget: new TaskBox(
                pos,
                doc.sliceString(pos, pos + 1) !== " ",
                tr.state.readOnly,
              ),
            }).range(pos - 1, pos + 2),
          );
        }
        syntaxTree(tr.state).iterate({
          from,
          to,
          enter(node) {
            if (
              node.name !== "StrongEmphasis" ||
              node.from < from ||
              node.to > to
            )
              return;
            const opening = node.node.firstChild;
            const closing = node.node.lastChild;
            if (
              opening?.name !== "EmphasisMark" ||
              closing?.name !== "EmphasisMark" ||
              opening.to >= closing.from
            )
              return;
            ranges.push(strongMark.range(opening.to, closing.from));
            if (
              selection.ranges.every(
                (range) => range.to < node.from || range.from > node.to,
              )
            ) {
              ranges.push(hiddenMarker.range(opening.from, opening.to));
              ranges.push(hiddenMarker.range(closing.from, closing.to));
            }
          },
        });
        continue;
      }
      ranges.push(
        Decoration.replace({
          widget: new RenderedBlock(
            doc.sliceString(from, to),
            from,
            references,
            block.tasks,
            tr.state.readOnly,
            block.render,
          ),
          block: true,
        }).range(from, to),
      );
    }
    return Decoration.set(ranges, true);
  },
  provide: (field) => EditorView.decorations.from(field),
});
