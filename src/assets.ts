let resolver: ((src: string) => Promise<string>) | undefined;
let cache = new Map<string, Promise<string>>();
export function configureAssets(read?: typeof resolver) {
  resolver = read;
}
export function resetAssets() {
  cache = new Map();
}
export async function hydrateImages(container: HTMLElement) {
  await Promise.all(
    [...container.querySelectorAll<HTMLImageElement>("img")].map(
      async (image) => {
        const src =
          image.getAttribute("data-local-src") ||
          image.getAttribute("src") ||
          "";
        if (!src || /^(https?:|data:|blob:)/i.test(src)) return;
        image.dataset.localSrc = src;
        image.removeAttribute("src");
        if (!resolver) {
          image.alt = `${image.alt}（本地图片需在桌面端打开）`;
          return;
        }
        try {
          let pending = cache.get(src);
          if (!pending) {
            pending = resolver(src);
            cache.set(src, pending);
            pending.catch(() => cache.delete(src));
          }
          const url = await pending;
          image.src = url;
          image.title = src;
          image.classList.remove("asset-error");
        } catch {
          image.classList.add("asset-error");
          image.title = `无法读取图片：${src}。请检查路径，或打开包含图片的工作文件夹。`;
        }
      },
    ),
  );
}
