import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { renderMarkdown } from "./markdown";
import tutorial from "./tutorial.md?raw";
export function setupFormatting(view: EditorView, editable: () => boolean) {
  const heading = document.querySelector<HTMLButtonElement>(
    '[data-format="heading"]',
  )!;
  heading.removeAttribute("data-format");
  heading.id = "heading-picker";
  heading.title = "标题与正文";
  heading.setAttribute("aria-haspopup", "menu");
  const menu = document.createElement("div");
  menu.className = "format-menu";
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  document.body.append(menu);
  function close() {
    menu.hidden = true;
    heading.setAttribute("aria-expanded", "false");
  }
  function commit(changes: any, selection?: { anchor: number; head?: number }) {
    if (!editable()) return;
    view.dispatch({
      changes,
      selection,
      userEvent: "input.format",
      annotations: isolateHistory.of("full"),
    });
    close();
    view.focus();
  }
  function lines(kind: string) {
    const sel = view.state.selection.main,
      doc = view.state.doc;
    const first = doc.lineAt(sel.from),
      last = doc.lineAt(
        sel.to > sel.from && doc.lineAt(sel.to).from === sel.to
          ? sel.to - 1
          : sel.to,
      );
    const changes = [];
    for (let n = first.number; n <= last.number; n++) {
      const line = doc.line(n);
      const raw = line.text.replace(
        /^\s{0,3}(?:#{1,6}\s+|>\s?|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/,
        "",
      );
      let prefix =
        kind === "body"
          ? ""
          : kind.startsWith("h")
            ? "#".repeat(Number(kind[1])) + " "
            : kind === "quote"
              ? "> "
              : kind === "ordered"
                ? `${n - first.number + 1}. `
                : kind === "task"
                  ? "- [ ] "
                  : "- ";
      changes.push({ from: line.from, to: line.to, insert: prefix + raw });
    }
    commit(changes);
  }
  function inline(kind: string) {
    const sel = view.state.selection.main,
      doc = view.state.doc,
      text = doc.sliceString(sel.from, sel.to);
    if (kind === "clear") {
      commit({
        from: sel.from,
        to: sel.to,
        insert: text
          .replace(/(\*\*|__)(.*?)\1/g, "$2")
          .replace(/(?<!\*)\*([^*]+)\*/g, "$1")
          .replace(/`([^`]+)`/g, "$1")
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
      });
      return;
    }
    if (kind === "link") {
      const insert = `[${text}](https://)`;
      commit(
        { from: sel.from, to: sel.to, insert },
        {
          anchor: sel.from + text.length + 3,
          head: sel.from + insert.length - 1,
        },
      );
      return;
    }
    const marker = kind === "bold" ? "**" : kind === "italic" ? "*" : "`";
    let from = sel.from,
      to = sel.to,
      insert = marker + text + marker,
      anchor = from + marker.length,
      head = anchor + text.length;
    if (
      text.startsWith(marker) &&
      text.endsWith(marker) &&
      text.length >= marker.length * 2
    ) {
      insert = text.slice(marker.length, -marker.length);
      anchor = from;
      head = from + insert.length;
    } else if (
      from >= marker.length &&
      doc.sliceString(from - marker.length, from) === marker &&
      doc.sliceString(to, to + marker.length) === marker
    ) {
      from -= marker.length;
      to += marker.length;
      insert = text;
      anchor = from;
      head = from + text.length;
    }
    commit({ from, to, insert }, { anchor, head });
  }
  function item(label: string, action: () => void, icon?: string) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.title = label;
    b.setAttribute("aria-label", label);
    b.textContent = icon || label;
    b.disabled = !editable();
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = action;
    return b;
  }
  function headings() {
    const group = document.createElement("div");
    group.className = "heading-options";
    for (const [key, label] of [
      ["body", "正文"],
      ...Array.from({ length: 6 }, (_, i) => [
        "h" + (i + 1),
        ["一级", "二级", "三级", "四级", "五级", "六级"][i] + "标题",
      ]),
    ])
      group.append(item(label, () => lines(key)));
    return group;
  }
  function show(x: number, y: number, context: boolean) {
    x = Number.isFinite(x)
      ? x
      : Math.max(8, view.dom.getBoundingClientRect().left + 30);
    y = Number.isFinite(y)
      ? y
      : Math.max(8, view.dom.getBoundingClientRect().top + 30);
    menu.replaceChildren();
    if (context) {
      const icons = document.createElement("div");
      icons.className = "context-icons";
      for (const [key, label, icon] of [
        ["bold", "加粗", "B"],
        ["italic", "斜体", "𝑰"],
        ["code", "行内代码", "‹›"],
        ["link", "链接", "↗"],
        ["quote", "引用", "❞"],
        ["ordered", "有序列表", "1."],
        ["unordered", "无序列表", "•"],
        ["task", "任务列表", "☑"],
      ])
        icons.append(
          item(
            label,
            () =>
              ["quote", "ordered", "unordered", "task"].includes(key)
                ? lines(key)
                : inline(key),
            icon,
          ),
        );
      menu.append(icons);
      const label = document.createElement("div");
      label.textContent = "格式";
      label.className = "menu-caption";
      menu.append(label);
    }
    menu.append(headings());
    if (context) menu.append(item("清除行内格式", () => inline("clear")));
    menu.hidden = false;
    menu.style.left =
      Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top =
      Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + "px";
    heading.setAttribute("aria-expanded", "true");
  }
  heading.onmousedown = (e) => e.preventDefault();
  heading.onclick = () => {
    if (!menu.hidden) {
      close();
      return;
    }
    const r = heading.getBoundingClientRect();
    show(r.left, r.bottom + 6, false);
  };
  view.dom.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    show(e.clientX, e.clientY, true);
  });
  menu.onkeydown = (e) => {
    const buttons = [
      ...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    let i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      close();
      view.focus();
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      i =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? buttons.length - 1
            : (i + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) %
              buttons.length;
      buttons[i]?.focus();
    }
  };
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target as Node) && e.target !== heading) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  const help = document.createElement("button");
  help.id = "help";
  help.textContent = "帮助";
  help.title = "帮助与教学";
  document.querySelector(".view-tools")!.append(help);
  const helpMenu = document.createElement("div");
  helpMenu.className = "help-menu";
  helpMenu.hidden = true;
  const lesson = document.createElement("button");
  lesson.textContent = "教学文档";
  helpMenu.append(lesson);
  document.body.append(helpMenu);
  help.onclick = () => (helpMenu.hidden = !helpMenu.hidden);
  lesson.onclick = () => {
    helpMenu.hidden = true;
    const dialog = document.createElement("dialog");
    dialog.className = "tutorial-dialog";
    dialog.innerHTML =
      '<header><strong>Quil 使用教学</strong><div><button class="download-tutorial">下载 Markdown</button><button class="close-tutorial" aria-label="关闭教学">×</button></div></header><article class="prose"></article>';
    dialog.querySelector("article")!.innerHTML = renderMarkdown(tutorial);
    dialog.querySelector<HTMLButtonElement>(".close-tutorial")!.onclick = () =>
      dialog.close();
    dialog.querySelector<HTMLButtonElement>(".download-tutorial")!.onclick =
      () => {
        const url = URL.createObjectURL(
          new Blob([tutorial], { type: "text/markdown;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "Quil使用教学.md";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
    dialog.onclose = () => {
      dialog.remove();
      view.focus();
    };
    document.body.append(dialog);
    dialog.showModal();
  };
  return { inline, lines };
}
