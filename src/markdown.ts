import type { Text } from "@codemirror/state";
import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
// Remove remote sources before the sanitized HTML is inserted into a live document.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.nodeName.toLowerCase() !== "img") return;
  node.removeAttribute("srcset");
  const src = node
    .getAttribute("src")
    ?.replace(/[\t\n\r]/g, "")
    .trim();
  if (src && /^(https?:|\/\/)/i.test(src)) {
    node.setAttribute(
      "data-remote-src",
      src.startsWith("//") ? "https:" + src : src,
    );
    node.removeAttribute("src");
  }
});
const rawBlockedTags = [
  "style",
  "iframe",
  "form",
  "input",
  "source",
  "picture",
  "video",
  "audio",
  "svg",
  "image",
  "link",
];
const md = new MarkdownIt({ html: true, linkify: true, typographer: false });
md.inline.ruler.before("escape", "math_inline", (state, silent) => {
  if (state.src[state.pos] !== "$" || state.src[state.pos + 1] === "$")
    return false;
  const end = state.src.indexOf("$", state.pos + 1);
  if (end <= state.pos + 1) return false;
  if (!silent) {
    const token = state.push("math_inline", "math", 0);
    token.content = state.src.slice(state.pos + 1, end);
  }
  state.pos = end + 1;
  return true;
});
md.renderer.rules.math_inline = (tokens, index) =>
  katex.renderToString(tokens[index].content, {
    throwOnError: false,
    trust: false,
  });
md.block.ruler.before("fence", "math_block", (state, start, end, silent) => {
  const line = state.src.slice(
    state.bMarks[start] + state.tShift[start],
    state.eMarks[start],
  );
  if (!line.startsWith("$$")) return false;
  let last = start,
    content = line.slice(2),
    closed = content.endsWith("$$");
  if (closed) content = content.slice(0, -2);
  else {
    content = "";
    for (last = start + 1; last < end; last++) {
      const part = state.src.slice(state.bMarks[last], state.eMarks[last]);
      if (part.trim() === "$$") {
        closed = true;
        break;
      }
      content += part + "\n";
    }
  }
  if (!closed) return false;
  if (silent) return true;
  const token = state.push("math_block", "div", 0);
  token.block = true;
  token.content = content;
  token.map = [start, last + 1];
  state.line = last + 1;
  return true;
});
md.renderer.rules.math_block = (tokens, index) =>
  `<div class="math-block">${katex.renderToString(tokens[index].content, { displayMode: true, throwOnError: false, trust: false })}</div>`;
const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, index, options, env, self) =>
  tokens[index].info.trim() === "mermaid"
    ? `<pre class="diagram" data-diagram="true">${md.utils.escapeHtml(tokens[index].content)}</pre>`
    : fence(tokens, index, options, env, self);
for (const kind of ["html_block", "html_inline"])
  md.renderer.rules[kind] = (tokens, index) =>
    DOMPurify.sanitize(tokens[index].content, {
      FORBID_TAGS: rawBlockedTags,
      FORBID_ATTR: [
        "style",
        "srcset",
        "background",
        "poster",
        "data-task-pos",
        "data-source-line",
        "data-source-end",
      ],
    });
// Only the first paragraph on a list marker's own line can start a task.
md.core.ruler.before("inline", "tasks", (state) => {
  if (!state.src.includes("[")) return;
  const lines = state.src.split("\n");
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
  }
  state.tokens.forEach((token, i) => {
    const item = state.tokens[i - 2];
    if (
      token.type !== "inline" ||
      item?.type !== "list_item_open" ||
      !item.map ||
      token.map?.[0] !== item.map[0] ||
      !/^\[[ xX]\](?:[ \t]|$)/.test(token.content)
    )
      return;
    const line = lines[item.map[0]];
    const match =
      /^(?:[ \t>]*)(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=[ \t]|$)/.exec(line);
    if (!match) return;
    token.meta = {
      ...token.meta,
      taskPos: offsets[item.map[0]] + match[0].length - 2,
      checked: match[1] !== " ",
    };
    token.content = token.content.slice(3);
  });
});
md.core.ruler.after("inline", "task_marker", (state) => {
  for (const token of state.tokens) {
    if (token.meta?.taskPos === undefined || !token.children) continue;
    const marker = new state.Token("task_marker", "span", 0);
    marker.meta = token.meta;
    token.children.unshift(marker);
  }
});
md.renderer.rules.task_marker = (tokens, i) =>
  `<span data-task-pos="${tokens[i].meta.taskPos}">${tokens[i].meta.checked ? "☑" : "☐"}</span>`;
md.core.ruler.push("source_lines", (state) => {
  if (!state.env.annotate) return;
  for (const token of state.tokens) {
    if (token.map && token.nesting !== -1) {
      token.attrSet("data-source-line", String(token.map[0] + 1));
      token.attrSet("data-source-end", String(token.map[1] + 1));
    }
  }
});
const sourceAttrs = (
  token: { map: [number, number] | null },
  env: { annotate?: boolean },
) =>
  env.annotate && token.map
    ? ` data-source-line="${token.map[0] + 1}" data-source-end="${token.map[1] + 1}"`
    : "";
const htmlBlock = md.renderer.rules.html_block!;
md.renderer.rules.html_block = (tokens, index, options, env, self) =>
  `<div${sourceAttrs(tokens[index], env)}>${htmlBlock(tokens, index, options, env, self)}</div>`;
const mathBlock = md.renderer.rules.math_block!;
md.renderer.rules.math_block = (tokens, index, options, env, self) =>
  mathBlock(tokens, index, options, env, self).replace(
    "<div ",
    `<div${sourceAttrs(tokens[index], env)} `,
  );
const mappedFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, index, options, env, self) => {
  const token = tokens[index];
  if (env.annotate && token.map && token.info.trim() !== "mermaid") {
    const lines = token.content.replace(/\n$/, "").split("\n");
    return `<pre${sourceAttrs(token, env)}><code>${lines.map((line, i) => `<span class="code-source-line" data-source-line="${token.map![0] + i + 2}">${md.utils.escapeHtml(line) || "&#8203;"}</span>`).join("")}</code></pre>`;
  }
  return mappedFence(tokens, index, options, env, self).replace(
    '<pre class="diagram"',
    `<pre${sourceAttrs(token, env)} class="diagram"`,
  );
};
function cleanMarkdown(output: string) {
  return DOMPurify.sanitize(output, {
    ADD_ATTR: ["data-diagram"],
    FORBID_TAGS: ["style", "iframe", "form", "input"],
  });
}

export function renderMarkdown(text: string, annotate = false) {
  return cleanMarkdown(md.render(text, { annotate }));
}

function parseDocument(text: string) {
  const env = { annotate: true, references: undefined };
  const tokens = md.parse(text, env);
  const groups: { fromLine: number; toLine: number; start: number }[] = [];
  tokens.forEach((token, start) => {
    if (token.level === 0 && token.map && token.nesting !== -1)
      groups.push({ fromLine: token.map[0], toLine: token.map[1], start });
  });
  const references = JSON.stringify(env.references ?? {});
  return {
    headings: tokens.flatMap((token, index) => {
      if (token.type !== "heading_open" || !token.map) return [];
      const inline = tokens[index + 1];
      const text = (inline?.children || [])
        .map((child) =>
          ["text", "code_inline", "math_inline", "image"].includes(child.type)
            ? child.content
            : ["softbreak", "hardbreak"].includes(child.type)
              ? " "
              : "",
        )
        .join("");
      return [
        {
          line: token.map[0] + 1,
          level: Number(token.tag.slice(1)),
          text: text || "（空标题）",
        },
      ];
    }),
    blocks: groups.map(({ fromLine, toLine, start }, index) => ({
      fromLine,
      toLine,
      tasks: tokens
        .slice(start, groups[index + 1]?.start)
        .flatMap((token) =>
          typeof token.meta?.taskPos === "number"
            ? [token.meta.taskPos as number]
            : [],
        ),
      render: () =>
        cleanMarkdown(
          md.renderer.render(
            tokens.slice(start, groups[index + 1]?.start),
            md.options,
            { ...env, annotate: false },
          ),
        ),
    })),
    references,
    render: () => cleanMarkdown(md.renderer.render(tokens, md.options, env)),
  };
}

let currentParse:
  { doc: Text; data: ReturnType<typeof parseDocument> } | undefined;
export function parsedMarkdown(doc: Text) {
  if (currentParse?.doc !== doc)
    currentParse = { doc, data: parseDocument(doc.toString()) };
  return currentParse.data;
}
export function releaseParsedMarkdown() {
  currentParse = undefined;
}
let serial = 0;
export async function renderDiagrams(container: HTMLElement) {
  const items = [...container.querySelectorAll<HTMLElement>("[data-diagram]")];
  if (!items.length) return;
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "neutral",
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    suppressErrorRendering: true,
  });
  for (const el of items) {
    if (!el.isConnected) continue;
    try {
      const { svg } = await mermaid.render(
        `quil-diagram-${++serial}`,
        el.textContent || "",
      );
      if (el.isConnected) {
        el.innerHTML = DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
        });
        el.removeAttribute("data-diagram");
      }
    } catch {
      el.textContent = "流程图语法有误，请检查 Mermaid 源码。";
      el.classList.add("render-error");
    }
  }
}
export const markdownFormat = {
  id: "markdown",
  extensions: ["md", "markdown", "mdown"],
  render: renderMarkdown,
};
