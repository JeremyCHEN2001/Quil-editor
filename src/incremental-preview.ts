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
  const blocks = [...template.content.childNodes].map((fresh) => {
    if (!(fresh instanceof Element)) return fresh;
    const key = fresh.outerHTML;
    const node = existing.get(key)?.pop() ?? fresh;
    fingerprints.set(node, key);
    return node;
  });

  // Remove stale blocks first so replacing one paragraph doesn't move its suffix.
  for (const stale of existing.values())
    for (const node of stale) node.remove();
  let cursor = root.firstChild;
  for (const node of blocks) {
    // Markdown emits text separators between blocks. Reuse them in place and
    // discard leftover separators when the following block has already survived.
    if (node.parentNode === root) {
      while (cursor && !(cursor instanceof Element)) {
        const next = cursor.nextSibling;
        cursor.remove();
        cursor = next;
      }
    }
    if (
      cursor &&
      (node === cursor ||
        (!(node instanceof Element) && node.isEqualNode(cursor)))
    )
      cursor = cursor.nextSibling;
    else root.insertBefore(node, cursor);
  }
  while (cursor) {
    const next = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
}
