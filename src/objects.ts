import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { renderMarkdown } from "./markdown";
import { hydrateImages } from "./assets";
export interface ObjectRequest {
  kind: "table" | "image";
  from: number;
  to: number;
  imageIndex?: number;
}
function cells(line: string) {
  const result: string[] = [];
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== "|") continue;
    let slashes = 0;
    for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) slashes++;
    if (slashes % 2) continue;
    result.push(line.slice(start, i).trim());
    start = i + 1;
  }
  result.push(line.slice(start).trim());
  if (result[0] === "") result.shift();
  if (result.at(-1) === "") result.pop();
  return result;
}
const escapeAttr = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
export function setupObjects(
  view: EditorView,
  canEdit: () => boolean,
  notify: (s: string) => void,
) {
  let opened = false;
  function edit(request: ObjectRequest) {
    if (!canEdit() || opened) return;
    opened = true;
    const original = view.state.doc,
      snapshot = original.sliceString(request.from, request.to);
    let from = request.from,
      to = request.to;
    const dialog = document.createElement("dialog");
    dialog.className = "object-dialog";
    dialog.innerHTML =
      '<form method="dialog"><header><h2></h2><button value="cancel" aria-label="关闭">×</button></header><div class="object-body"></div><p class="object-error" role="alert"></p><footer><button value="cancel">取消</button><button type="button" class="delete-object">删除</button><button type="button" class="apply-object">应用</button></footer></form>';
    const body = dialog.querySelector<HTMLElement>(".object-body")!;
    const title = dialog.querySelector("h2")!;
    let serialize: () => string;
    if (request.kind === "table") {
      title.textContent = "编辑表格";
      const lines = snapshot.trim().split("\n");
      let rows =
        lines.length >= 2
          ? [cells(lines[0]), ...lines.slice(2).map(cells)]
          : [
              ["列 1", "列 2"],
              ["", ""],
            ];
      let aligns: string[] = (lines[1] ? cells(lines[1]) : []).map((value) =>
        value.startsWith(":")
          ? value.endsWith(":")
            ? "center"
            : "left"
          : value.endsWith(":")
            ? "right"
            : "left",
      );
      const width = Math.max(1, ...rows.map((row) => row.length));
      rows = rows.map((row) =>
        Array.from({ length: width }, (_, i) => row[i] || ""),
      );
      while (aligns.length < width) aligns.push("left");
      const hint = document.createElement("p");
      hint.textContent =
        "单元格支持 Markdown。Tab 切换单元格；更改统一应用，可一次撤销。";
      body.append(hint);
      const controls = document.createElement("div");
      controls.className = "object-actions";
      const grid = document.createElement("div");
      grid.className = "table-grid";
      body.append(controls, grid);
      const action = (label: string, fn: () => void) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.onclick = fn;
        controls.append(b);
      };
      let selectedRow = 1,
        selectedCol = 0;
      function draw() {
        grid.replaceChildren();
        const table = document.createElement("table"),
          head = document.createElement("tr");
        head.append(document.createElement("th"));
        aligns.forEach((value, column) => {
          const th = document.createElement("th"),
            select = document.createElement("select");
          select.setAttribute("aria-label", `第 ${column + 1} 列对齐`);
          for (const [key, label] of [
            ["left", "左对齐"],
            ["center", "居中"],
            ["right", "右对齐"],
          ]) {
            const option = document.createElement("option");
            option.value = key;
            option.textContent = label;
            select.append(option);
          }
          select.value = value;
          select.onchange = () => (aligns[column] = select.value);
          th.append(select);
          head.append(th);
        });
        table.append(head);
        rows.forEach((row, r) => {
          const tr = document.createElement("tr"),
            label = document.createElement("th");
          label.textContent = r === 0 ? "表头" : String(r);
          tr.append(label);
          row.forEach((value, c) => {
            const td = document.createElement("td"),
              input = document.createElement("input");
            input.value = value;
            input.setAttribute("aria-label", `第 ${r + 1} 行第 ${c + 1} 列`);
            input.oninput = () => (rows[r][c] = input.value);
            input.onfocus = () => {
              selectedRow = r;
              selectedCol = c;
            };
            td.append(input);
            tr.append(td);
          });
          table.append(tr);
        });
        grid.append(table);
      }
      action("添加行", () => {
        rows.splice(selectedRow + 1, 0, Array(aligns.length).fill(""));
        selectedRow++;
        draw();
      });
      action("添加列", () => {
        aligns.splice(selectedCol + 1, 0, "left");
        rows.forEach((row) => row.splice(selectedCol + 1, 0, ""));
        selectedCol++;
        draw();
      });
      action("删除当前行", () => {
        if (selectedRow === 0) {
          notify("表头不能删除。");
          return;
        }
        rows.splice(selectedRow, 1);
        selectedRow = Math.max(0, selectedRow - 1);
        draw();
      });
      action("删除当前列", () => {
        if (aligns.length === 1) {
          notify("至少保留一列。");
          return;
        }
        rows.forEach((row) => row.splice(selectedCol, 1));
        aligns.splice(selectedCol, 1);
        selectedCol = Math.max(0, selectedCol - 1);
        draw();
      });
      draw();
      serialize = () => {
        const row = (values: string[]) =>
          "| " +
          values
            .map((v) => v.replace(/(?<!\\)\|/g, "\\|").replace(/\n/g, " "))
            .join(" | ") +
          " |";
        return (
          [
            row(rows[0]),
            row(
              aligns.map((a) =>
                a === "center" ? ":---:" : a === "right" ? "---:" : ":---",
              ),
            ),
            ...rows.slice(1).map(row),
          ].join("\n") + "\n"
        );
      };
    } else {
      title.textContent = "编辑图片";
      let source = "";
      if (snapshot) {
        const ranges: { from: number; to: number }[] = [];
        const tree = ensureSyntaxTree(view.state, to, 200);
        tree?.iterate({
          from,
          to,
          enter(node) {
            if (node.name === "Image") {
              ranges.push({ from: node.from, to: node.to });
              return false;
            }
          },
        });
        if (!ranges.length) {
          for (const match of snapshot.matchAll(/<img\b[^>]*>/gi))
            ranges.push({
              from: from + match.index!,
              to: from + match.index! + match[0].length,
            });
        }
        const range = ranges[request.imageIndex || 0];
        if (!range) {
          opened = false;
          notify("无法定位这张图片，请使用源码编辑。");
          return;
        }
        from = range.from;
        to = range.to;
        source = original.sliceString(from, to);
      }
      const parsed = document.createElement("div");
      parsed.innerHTML = renderMarkdown(source);
      const img = parsed.querySelector("img");
      const field = (label: string, value: string, type = "text") => {
        const wrapper = document.createElement("label");
        wrapper.textContent = label;
        const input = document.createElement("input");
        input.type = type;
        input.value = value;
        wrapper.append(input);
        body.append(wrapper);
        return input;
      };
      const src = field(
          "图片路径或 HTTPS 地址",
          img?.getAttribute("src") ||
            img?.getAttribute("data-remote-src") ||
            "",
        ),
        alt = field("替代文字", img?.getAttribute("alt") || ""),
        width = field(
          "宽度（像素，留空为原始尺寸）",
          img?.getAttribute("width") || "",
          "number",
        );
      width.min = "1";
      width.max = "4096";
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = "image/png,image/jpeg,image/gif,image/webp";
      picker.hidden = true;
      const pickButton = document.createElement("button");
      pickButton.type = "button";
      pickButton.textContent = "从本地选择图片";
      pickButton.onclick = () => picker.click();
      picker.onchange = () => {
        const file = picker.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
          notify("图片超过 5MB。");
          return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const data = String(reader.result);
            const path = window.quil
              ? await window.quil.importImage(data)
              : data;
            if (!dialog.open) return;
            src.value = path;
            if (!alt.value) alt.value = file.name;
            update();
          } catch (e) {
            notify(String(e));
          }
        };
        reader.readAsDataURL(file);
      };
      body.append(pickButton, picker);
      const preview = document.createElement("div");
      preview.className = "image-inspector";
      body.append(preview);
      const zoom = document.createElement("button");
      zoom.type = "button";
      zoom.textContent = "切换原始尺寸";
      zoom.onclick = () => preview.classList.toggle("actual-size");
      body.append(zoom);
      function update() {
        preview.replaceChildren();
        if (src.value) {
          const image = document.createElement("img");
          if (/^https?:\/\//i.test(src.value))
            image.dataset.remoteSrc = src.value;
          else if (/^data:image\//i.test(src.value))
            image.setAttribute("src", src.value);
          else image.dataset.localSrc = src.value;
          image.alt = alt.value;
          if (width.value) image.width = Number(width.value);
          preview.append(image);
          void hydrateImages(preview);
        }
      }
      src.onchange = update;
      alt.oninput = update;
      width.oninput = update;
      update();
      serialize = () => {
        if (
          !src.value.trim() ||
          !(
            /^(https:\/\/|data:image\/(png|jpeg|gif|webp);base64,)/i.test(
              src.value,
            ) || !/^([a-z][a-z\d+.-]*:|[/\\])/i.test(src.value)
          )
        )
          throw Error("请输入相对路径、HTTPS 地址或嵌入图片。");
        if (
          width.value &&
          (!Number.isInteger(Number(width.value)) ||
            Number(width.value) < 1 ||
            Number(width.value) > 4096)
        )
          throw Error("宽度必须为 1–4096 的整数。");
        return width.value
          ? `<img src="${escapeAttr(src.value.trim())}" alt="${escapeAttr(alt.value)}" width="${width.value}">`
          : `![${alt.value.replace(/[\\\[\]]/g, "\\$&")}](<${src.value.trim().replace(/>/g, "%3E")}>)`;
      };
    }
    function apply(insert: string) {
      if (!canEdit() || view.state.doc !== original) {
        notify("文档已变化，请重新打开对象编辑器。");
        dialog.close();
        return;
      }
      view.dispatch({
        changes: { from, to, insert },
        annotations: isolateHistory.of("full"),
        userEvent: "input.object",
      });
      dialog.close();
      view.focus();
    }
    dialog.querySelector<HTMLButtonElement>(".delete-object")!.disabled =
      from === to;
    dialog.querySelector<HTMLButtonElement>(".delete-object")!.onclick = () =>
      apply("");
    dialog.querySelector<HTMLButtonElement>(".apply-object")!.onclick = () => {
      try {
        const text = serialize();
        apply(
          request.kind === "table" && request.from === request.to
            ? "\n\n" + text + "\n"
            : text,
        );
      } catch (e) {
        dialog.querySelector(".object-error")!.textContent = String(e);
      }
    };
    dialog.addEventListener("close", () => {
      opened = false;
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
  }
  view.dom.addEventListener("quil-object", (event) =>
    edit((event as CustomEvent<ObjectRequest>).detail),
  );
  return {
    edit,
    insert: (kind: "table" | "image") => {
      const from = view.state.selection.main.head;
      edit({ kind, from, to: from });
    },
  };
}
