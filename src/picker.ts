export interface PickerItem {
  title: string;
  detail?: string;
  run: () => void | Promise<unknown>;
}
export interface PickerResult {
  items: PickerItem[];
  status: string;
}

// One modal owns focus and rejects stale async results. Item labels are always text.
export function createPicker(notify: (message: string) => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "navigation-dialog";
  dialog.setAttribute("aria-labelledby", "navigation-title");
  dialog.innerHTML = `<header><strong id="navigation-title"></strong><button type="button" aria-label="关闭导航">×</button></header>
    <input id="navigation-query" type="text" role="combobox" aria-autocomplete="list" aria-controls="navigation-results" aria-expanded="true" autocomplete="off" spellcheck="false">
    <p id="navigation-status" role="status"></p><div id="navigation-results" role="listbox"></div>
    <small>↑ ↓ 选择 · Enter 确认 · Esc 关闭</small>`;
  document.body.append(dialog);
  const input = dialog.querySelector<HTMLInputElement>("input")!;
  const list = dialog.querySelector<HTMLElement>("[role=listbox]")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  let items: PickerItem[] = [],
    selected = 0,
    revision = 0,
    timer = 0;
  let previous: HTMLElement | null;
  let load: (query: string) => Promise<PickerResult>;
  let cleanup: (() => void) | undefined;
  const invalidate = () => {
    revision++;
    clearTimeout(timer);
  };
  const select = (index: number) => {
    selected = index;
    [...list.children].forEach((el, i) =>
      el.setAttribute("aria-selected", String(i === index)),
    );
    const option = list.children[index];
    if (option) {
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  function close() {
    invalidate();
    cleanup?.();
    cleanup = undefined;
    dialog.close();
    if (previous?.isConnected) previous.focus();
  }
  async function run(index: number) {
    const item = items[index];
    if (!item) return;
    close();
    try {
      await item.run();
    } catch (e) {
      notify(`操作失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  async function refresh(id: number) {
    try {
      const result = await load(input.value);
      if (id !== revision || !dialog.open) return;
      items = result.items;
      status.textContent = result.status;
      list.replaceChildren(
        ...items.map((item, index) => {
          const row = document.createElement("div");
          row.id = `navigation-option-${index}`;
          row.setAttribute("role", "option");
          const title = document.createElement("span"),
            detail = document.createElement("small");
          title.textContent = item.title;
          detail.textContent = item.detail || "";
          row.append(title, detail);
          row.onmousedown = (e) => e.preventDefault();
          row.onclick = () => void run(index);
          return row;
        }),
      );
      select(0);
    } catch (e) {
      if (id !== revision || !dialog.open) return;
      status.textContent = `读取失败：${e instanceof Error ? e.message : String(e)}`;
    }
  }
  input.oninput = () => {
    invalidate();
    items = [];
    list.replaceChildren();
    select(0);
    status.textContent = "正在查找…";
    const id = revision;
    timer = window.setTimeout(() => void refresh(id), 180);
  };
  dialog.onkeydown = (event) => {
    if (event.isComposing) return;
    if (
      ["ArrowDown", "ArrowUp", "Enter"].includes(event.key) &&
      event.target === input
    ) {
      event.preventDefault();
      if (event.key === "Enter") void run(selected);
      else if (items.length)
        select(
          (selected + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
            items.length,
        );
    }
    // App shortcuts must not replace a document while a modal is being edited.
    event.stopPropagation();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  dialog.querySelector("button")!.onclick = close;
  return {
    open(
      title: string,
      placeholder: string,
      loader: typeof load,
      onClose?: () => void,
    ) {
      if (dialog.open || document.querySelector("dialog[open]")) return;
      previous = document.activeElement as HTMLElement | null;
      load = loader;
      cleanup = onClose;
      dialog.querySelector("strong")!.textContent = title;
      input.setAttribute("aria-label", title);
      input.placeholder = placeholder;
      input.value = "";
      items = [];
      list.replaceChildren();
      input.removeAttribute("aria-activedescendant");
      status.textContent = "正在查找…";
      invalidate();
      dialog.showModal();
      input.focus();
      void refresh(revision);
    },
  };
}

export function filterByWords<T>(
  items: T[],
  query: string,
  text: (item: T) => string,
): T[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) =>
    words.every((word) => text(item).toLocaleLowerCase().includes(word)),
  );
}
