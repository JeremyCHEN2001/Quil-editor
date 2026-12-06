import { EditorView } from "@codemirror/view";
interface Point {
  line: number;
  y: number;
}
export function interpolate(
  points: Point[],
  value: number,
  from: "line" | "y",
  to: "line" | "y",
) {
  if (!points.length) return 0;
  let low = 0,
    high = points.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (points[mid][from] < value) low = mid + 1;
    else high = mid;
  }
  if (low === 0) return points[0][to];
  if (low === points.length) return points[low - 1][to];
  const a = points[low - 1],
    b = points[low];
  const fraction = (value - a[from]) / (b[from] - a[from]);
  return a[to] + fraction * (b[to] - a[to]);
}

export function scrollAnchors(
  byLine: Map<number, number>,
  lines: number,
  endY: number,
) {
  const points: Point[] = [];
  let lastY = 0;
  for (const [line, y] of [...byLine].sort(([a], [b]) => a - b)) {
    if (
      Number.isInteger(line) &&
      line >= 1 &&
      line <= lines &&
      y >= lastY &&
      y <= endY
    ) {
      points.push({ line, y });
      lastY = y;
    }
  }
  if (points[0]?.line !== 1) points.unshift({ line: 1, y: 0 });
  points.push({ line: lines + 1, y: endY });
  return points;
}

function span(view: EditorView, block: { from: number; to: number }) {
  const start = view.state.doc.lineAt(block.from).number;
  const end = view.state.doc.lineAt(block.to);
  return {
    start,
    count: Math.max(1, end.number - start + (end.from === block.to ? 0 : 1)),
  };
}
export function sourcePosition(view: EditorView) {
  const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
  const { start, count } = span(view, block);
  return Math.max(
    1,
    start +
      ((view.scrollDOM.scrollTop - block.top) / Math.max(1, block.height)) *
        count,
  );
}
export function sourceTop(view: EditorView, line: number) {
  const n = Math.min(view.state.doc.lines, Math.max(1, Math.floor(line)));
  const block = view.lineBlockAt(view.state.doc.line(n).from);
  const { start, count } = span(view, block);
  return block.top + ((line - start) / count) * block.height;
}
export function setupScrollSync(
  view: EditorView,
  preview: HTMLElement,
  enabled: () => boolean,
) {
  let points: Point[] = [],
    locked = false,
    frame = 0,
    scheduled = 0;
  function rebuild() {
    const root = preview.getBoundingClientRect(),
      byLine = new Map<number, number>();
    for (const el of preview.querySelectorAll<HTMLElement>(
      "[data-source-line]",
    )) {
      const line = Number(el.dataset.sourceLine);
      const y = el.getBoundingClientRect().top - root.top + preview.scrollTop;
      if (!byLine.has(line)) byLine.set(line, y);
    }
    points = scrollAnchors(
      byLine,
      view.state.doc.lines,
      Math.max(
        0,
        preview.scrollHeight -
          parseFloat(getComputedStyle(preview).paddingBottom),
      ),
    );
  }
  const sourceLine = () => sourcePosition(view);
  const sourceY = (line: number) => sourceTop(view, line);
  function unlock() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        locked = false;
      });
    });
  }
  function sync(direction: "source" | "preview") {
    if (locked || !enabled()) return;
    locked = true;
    if (direction === "source")
      preview.scrollTop = interpolate(points, sourceLine(), "line", "y");
    else
      view.scrollDOM.scrollTop = sourceY(
        interpolate(points, preview.scrollTop, "y", "line"),
      );
    unlock();
  }
  view.scrollDOM.addEventListener("scroll", () => sync("source"), {
    passive: true,
  });
  preview.addEventListener("scroll", () => sync("preview"), { passive: true });
  const refresh = () => {
    cancelAnimationFrame(scheduled);
    scheduled = requestAnimationFrame(() => {
      rebuild();
      sync("source");
    });
  };
  const observer = new ResizeObserver(refresh);
  observer.observe(preview);
  preview.addEventListener("load", refresh, true);
  return {
    refresh,
    rebuild,
    sourceLine,
    previewLine: () => interpolate(points, preview.scrollTop, "y", "line"),
    suspend: () => {
      locked = true;
      unlock();
    },
  };
}
