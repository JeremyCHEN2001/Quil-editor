import {
  defaultTreeAdapter,
  html,
  parse,
  serialize,
  type DefaultTreeAdapterTypes,
} from "parse5";

type Parent = DefaultTreeAdapterTypes.ParentNode;
type Element = DefaultTreeAdapterTypes.Element;

const blockedElements = new Set([
  "base",
  "embed",
  "frame",
  "frameset",
  "iframe",
  "link",
  "meta",
  "object",
  "portal",
  "script",
  "template",
]);
const resourceAttributes = new Set([
  "action",
  "archive",
  "background",
  "cite",
  "data",
  "formaction",
  "href",
  "imagesrcset",
  "manifest",
  "ping",
  "poster",
  "src",
  "srcdoc",
  "srcset",
  "target",
  "usemap",
]);
const inlineImage =
  /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[\w+/=]+$/i;
const policy =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";

function imagePath(source: string) {
  const path = source.trim().split(/[?#]/, 1)[0];
  return path && !/^[a-z][a-z\d+.-]*:|^[/\\]|[\u0000-\u001f]/i.test(path)
    ? path
    : "";
}

function prepareHtml(source: string) {
  // parse5 builds a tree without starting resource requests or running the document.
  const document = parse(source, { scriptingEnabled: false });
  const images: { element: Element; path: string }[] = [];
  function clean(parent: Parent) {
    parent.childNodes = parent.childNodes.filter((node) => {
      if (!("tagName" in node)) return true;
      if (
        node.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
        blockedElements.has(node.tagName)
      )
        return false;
      const imageSrc =
        node.tagName === "img"
          ? node.attrs.find((attr) => attr.name === "src")?.value.trim()
          : undefined;
      node.attrs = node.attrs.filter(
        ({ name }) =>
          !name.startsWith("on") &&
          name !== "autofocus" &&
          !resourceAttributes.has(name),
      );
      if (imageSrc && inlineImage.test(imageSrc))
        node.attrs.push({ name: "src", value: imageSrc });
      else if (imageSrc) {
        const path = imagePath(imageSrc);
        if (path) images.push({ element: node, path });
        else node.attrs.push({ name: "title", value: "预览未加载此图片" });
      }
      clean(node);
      return true;
    });
  }
  clean(document);
  return { document, images };
}

export function htmlImageSources(source: string) {
  return [...new Set(prepareHtml(source).images.map(({ path }) => path))];
}

export async function renderHtmlPreview(
  source: string,
  readImage: (path: string) => Promise<string | undefined>,
  isCurrent: () => boolean,
) {
  const { document, images } = prepareHtml(source);
  const resolved = new Map<string, string | undefined>();
  let remaining = 28 * 1024 * 1024;
  for (const { element, path } of images) {
    if (!isCurrent()) return;
    if (!resolved.has(path))
      resolved.set(path, await readImage(path).catch(() => undefined));
    const image = resolved.get(path);
    if (image && image.length <= remaining && inlineImage.test(image)) {
      remaining -= image.length;
      element.attrs.push({ name: "src", value: image });
    } else element.attrs.push({ name: "title", value: "无法加载本地图片" });
  }
  // Put the policy before any document content, including author CSS.
  const root = document.childNodes.find(
    (node): node is Element => "tagName" in node && node.tagName === "html",
  )!;
  const head = root.childNodes.find(
    (node): node is Element => "tagName" in node && node.tagName === "head",
  )!;
  const meta = defaultTreeAdapter.createElement("meta", html.NS.HTML, [
    { name: "http-equiv", value: "Content-Security-Policy" },
    { name: "content", value: policy },
  ]);
  if (head.childNodes.length)
    defaultTreeAdapter.insertBefore(head, meta, head.childNodes[0]);
  else defaultTreeAdapter.appendChild(head, meta);
  if (!document.childNodes.some((node) => node.nodeName === "#documentType"))
    defaultTreeAdapter.setDocumentType(document, "html", "", "");
  return serialize(document, { scriptingEnabled: false });
}
