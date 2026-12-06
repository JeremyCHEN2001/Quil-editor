// Preserve identical rendered blocks, including already loaded images and diagrams.
const fingerprints = new WeakMap<Element, string>();
export function patchPreview(root: HTMLElement, html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const existing = new Map<string, Element[]>();
  for (
    let node = root.lastElementChild;
    node;
    node = node.previousElementSibling
  ) {
    const key = fingerprints.get(node) || node.outerHTML;
    const list = existing.get(key) || [];
    list.push(node);
    existing.set(key, list);
  }
  let cursor: ChildNode | null = root.firstChild;
  for (const fresh of [...template.content.childNodes]) {
    let node: Node = fresh;
    if (fresh instanceof Element) {
      const key = fresh.outerHTML;
      node = existing.get(key)?.pop() || fresh;
      fingerprints.set(node as Element, key);
    }
    if (node === cursor) cursor = cursor.nextSibling;
    else root.insertBefore(node, cursor);
  }
  while (cursor) {
    const next = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
}
