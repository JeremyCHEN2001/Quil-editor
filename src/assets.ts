let resolver: ((src: string) => Promise<string>) | undefined;
let cache = new Map<string, Promise<string>>();
let allowRemote = false;
const hydrated = new WeakMap<HTMLImageElement, typeof cache>();
export function configureAssets(read?: typeof resolver) {
  resolver = read;
}
export function setRemoteImages(allowed: boolean) {
  allowRemote = allowed;
}
export function resetAssets() {
  cache = new Map();
}
export function localImageSources(container: ParentNode) {
  return [
    ...new Set(
      [...container.querySelectorAll("img")]
        .map(
          (image) =>
            image.getAttribute("data-local-src") ||
            image.getAttribute("src") ||
            "",
        )
        .filter((src) => src && !/^(https?:|data:|blob:|\/\/)/i.test(src)),
    ),
  ];
}
export async function readLocalImage(src: string) {
  if (!resolver) return;
  const currentCache = cache;
  let pending = currentCache.get(src);
  if (!pending) {
    pending = resolver(src);
    currentCache.set(src, pending);
    pending.catch(() => currentCache.delete(src));
  }
  const url = await pending;
  if (currentCache === cache) return url;
}
export async function hydrateImages(container: HTMLElement) {
  const currentCache = cache;
  const issues = await Promise.all(
    [...container.querySelectorAll<HTMLImageElement>("img")].map(
      async (image) => {
        const remote = image.dataset.remoteSrc;
        if (remote) {
          // Only HTTPS may be enabled by the document owner.
          if (allowRemote && /^https:\/\//i.test(remote)) {
            if (image.getAttribute("src") !== remote)
              image.setAttribute("src", remote);
            image.removeAttribute("title");
            return null;
          }
          image.removeAttribute("src");
          image.title = "远程图片已停用，可在更多设置中启用 HTTPS 图片";
          return remote;
        }
        const src =
          image.getAttribute("data-local-src") ||
          image.getAttribute("src") ||
          "";
        if (!src || /^(https?:|data:|blob:)/i.test(src)) return null;
        if (hydrated.get(image) === currentCache) return null;
        image.dataset.localSrc = src;
        image.removeAttribute("src");
        try {
          const url = await readLocalImage(src);
          if (!url) throw Error("本地图片不可用");
          image.src = url;
          hydrated.set(image, currentCache);
          image.title = src;
          image.classList.remove("asset-error");
          return null;
        } catch {
          image.classList.add("asset-error");
          image.title = `无法读取图片：${src}`;
          return src;
        }
      },
    ),
  );
  return [...new Set(issues.filter((item): item is string => item !== null))];
}
