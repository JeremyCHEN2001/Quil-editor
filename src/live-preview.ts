import type { Text } from "@codemirror/state";
import { StateField, StateEffect } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import { blocks, renderMarkdown, renderDiagrams } from "./markdown";
import { hydrateImages } from "./assets";
export type Mode = "focus" | "split" | "source";
export const changeMode = StateEffect.define<Mode>();
export const modeField = StateField.define<Mode>({
  create: () => "focus",
  update: (value, tr) =>
    (tr.effects.find((e) => e.is(changeMode))?.value as Mode) ?? value,
});
class RenderedBlock extends WidgetType {
  constructor(
    readonly text: string,
    readonly from: number,
  ) {
    super();
  }
  eq(other: RenderedBlock) {
    return other.text === this.text && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "live-block prose";
    el.innerHTML = renderMarkdown(this.text);
    el.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      const caret = (
        document as Document & {
          caretRangeFromPoint: (x: number, y: number) => Range | null;
        }
      ).caretRangeFromPoint(event.clientX, event.clientY);
      let offset = 0,
        scan = 0;
      if (caret && el.contains(caret.startContainer)) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const text = node.textContent || "";
          const at = this.text.indexOf(text, scan);
          if (at >= 0) {
            if (node === caret.startContainer) {
              offset = at + caret.startOffset;
              break;
            }
            scan = at + text.length;
          }
        }
      }
      event.preventDefault();
      const target = event.target as HTMLElement;
      if (target.closest("table,img,.object-edit")) {
        this.requestObject(el, target);
        return;
      }
      view.dispatch({
        selection: {
          anchor: event.shiftKey
            ? view.state.selection.main.anchor
            : this.from + offset,
          head: this.from + offset,
        },
      });
      view.focus();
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
  requestObject(el: HTMLElement, target: HTMLElement) {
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
  ignoreEvent() {
    return false;
  }
}
const parsedBlocks = new WeakMap<Text, ReturnType<typeof blocks>>();
export const livePreview = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.state.field(modeField) !== "focus") return Decoration.none;
    if (
      !tr.docChanged &&
      !tr.selection &&
      !tr.effects.some((e) => e.is(changeMode))
    )
      return value;
    const doc = tr.state.doc,
      selection = tr.state.selection;
    const ranges = [];
    let currentBlocks = parsedBlocks.get(doc);
    if (!currentBlocks) {
      currentBlocks = blocks(doc.toString());
      parsedBlocks.set(doc, currentBlocks);
    }
    for (const block of currentBlocks) {
      const from = doc.line(Math.min(block.fromLine + 1, doc.lines)).from,
        to =
          block.toLine < doc.lines
            ? doc.line(block.toLine + 1).from
            : doc.length;
      if (
        to <= from ||
        selection.ranges.some((r) => r.from <= to && r.to >= from)
      )
        continue;
      ranges.push(
        Decoration.replace({
          widget: new RenderedBlock(doc.sliceString(from, to), from),
          block: true,
        }).range(from, to),
      );
    }
    return Decoration.set(ranges, true);
  },
  provide: (field) => EditorView.decorations.from(field),
});
