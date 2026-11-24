import type { OpenedDocument } from "./document-session";
export interface TreeEntry {
  name: string;
  path: string;
  directory: boolean;
}
export interface WorkspaceBridge {
  currentWorkspace: () => Promise<{
    name: string;
    entries: TreeEntry[];
  } | null>;
  chooseWorkspace: () => Promise<{ name: string; entries: TreeEntry[] } | null>;
  listDirectory: (path: string) => Promise<TreeEntry[]>;
  openWorkspaceFile: (path: string) => Promise<OpenedDocument>;
}
export function setupFileTree(
  host: HTMLElement,
  bridge: WorkspaceBridge | undefined,
  open: (entry: TreeEntry) => Promise<boolean>,
  notify: (message: string) => void,
) {
  const controls = document.createElement("div");
  controls.className = "tree-controls";
  const choose = document.createElement("button");
  choose.textContent = "打开文件夹";
  choose.id = "open-folder";
  const refresh = document.createElement("button");
  refresh.textContent = "↻";
  refresh.title = "刷新文件树";
  refresh.id = "refresh-tree";
  refresh.disabled = true;
  const label = document.createElement("div");
  label.className = "tree-root";
  const tree = document.createElement("nav");
  tree.setAttribute("aria-label", "文件夹文件");
  controls.append(choose, refresh);
  host.append(controls, label, tree);
  let selected = "",
    loaded = false;
  const expanded = new Set<string>();
  async function draw(parent: HTMLElement, entries: TreeEntry[], depth = 0) {
    parent.replaceChildren();
    for (const entry of entries) {
      const item = document.createElement("div"),
        button = document.createElement("button");
      button.className = "tree-entry";
      button.dataset.path = entry.path;
      button.style.paddingLeft = `${10 + depth * 14}px`;
      button.textContent = `${entry.directory ? (expanded.has(entry.path) ? "▾" : "▸") : "▧"}  ${entry.name}`;
      button.title = entry.path;
      if (entry.path === selected) button.setAttribute("aria-current", "page");
      item.append(button);
      parent.append(item);
      if (entry.directory) {
        button.setAttribute("aria-expanded", String(expanded.has(entry.path)));
        const children = document.createElement("div");
        item.append(children);
        const render = async () => {
          children.hidden = !expanded.has(entry.path);
          button.setAttribute("aria-expanded", String(!children.hidden));
          button.textContent = `${children.hidden ? "▸" : "▾"}  ${entry.name}`;
          if (!children.hidden)
            await draw(
              children,
              await bridge!.listDirectory(entry.path),
              depth + 1,
            );
        };
        button.onclick = () => {
          expanded.has(entry.path)
            ? expanded.delete(entry.path)
            : expanded.add(entry.path);
          void render().catch((e) => notify(String(e)));
        };
        if (expanded.has(entry.path)) await render();
      } else
        button.onclick = async () => {
          if (await open(entry)) {
            selected = entry.path;
            tree
              .querySelectorAll("[aria-current]")
              .forEach((el) => el.removeAttribute("aria-current"));
            button.setAttribute("aria-current", "page");
          }
        };
    }
  }
  const reload = async () => {
    if (!loaded) return;
    try {
      await draw(tree, await bridge!.listDirectory(""));
    } catch (e) {
      notify(`文件夹读取失败：${e}`);
    }
  };
  choose.onclick = async () => {
    if (!bridge) {
      notify("文件夹工作区需在桌面版使用。");
      return;
    }
    try {
      const result = await bridge.chooseWorkspace();
      if (!result) return;
      loaded = true;
      expanded.clear();
      selected = "";
      label.textContent = result.name;
      refresh.disabled = false;
      await draw(tree, result.entries);
    } catch (e) {
      notify(String(e));
    }
  };
  if (bridge)
    void bridge
      .currentWorkspace()
      .then(async (result) => {
        if (!result || loaded) return;
        loaded = true;
        label.textContent = result.name;
        refresh.disabled = false;
        await draw(tree, result.entries);
      })
      .catch((e) => notify(`无法恢复工作区：${e}`));
  refresh.onclick = () => void reload();
  window.addEventListener("focus", () => void reload());
  return {
    refresh: reload,
    select: async (path: string) => {
      selected = path;
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i++)
        expanded.add(parts.slice(0, i).join("/"));
      await reload();
    },
  };
}
