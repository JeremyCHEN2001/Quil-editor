const svgNamespace = "http://www.w3.org/2000/svg";
const filterId = "quil-glass-refraction";

function refractionMap() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const paint = canvas.getContext("2d");
  if (!paint) return;

  const map = paint.createImageData(size, size);
  // A beveled pane bends light most at the rim. Red and green store the
  // horizontal and vertical displacement of the pixels sampled behind it.
  const bevel = (position: number) => {
    const edge = Math.min(position, size - position - 1);
    const rim = Math.max(0, 1 - edge / 14);
    return Math.sign(size / 2 - position) * rim * rim * (3 - 2 * rim);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pixel = (y * size + x) * 4;
      map.data[pixel] = 128 + bevel(x) * 112;
      map.data[pixel + 1] = 128 + bevel(y) * 58;
      map.data[pixel + 3] = 255;
    }
  }
  paint.putImageData(map, 0, 0);
  return canvas.toDataURL("image/png");
}

function mountRefraction() {
  if (!CSS.supports("backdrop-filter", 'url("#quil-glass-refraction")')) return;
  const map = refractionMap();
  if (!map) return;

  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("glass-definitions");
  svg.innerHTML = `<filter id="${filterId}" x="0" y="0" width="1" height="1"
    filterUnits="objectBoundingBox" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
    <feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="bevel" />
    <feDisplacementMap in="SourceGraphic" in2="bevel" scale=".10" xChannelSelector="R" yChannelSelector="G" />
  </filter>`;
  svg.querySelector("feImage")!.setAttribute("href", map);
  document.body.append(svg);
  document.documentElement.classList.add("has-glass-refraction");
}

let mounted = false;
export function mountGlassEffects() {
  if (mounted) return;
  mounted = true;
  mountRefraction();

  const motion = matchMedia(
    "(hover: hover) and (prefers-reduced-motion: no-preference)",
  );
  for (const surface of document.querySelectorAll<HTMLElement>(
    "#toolbar, #menu, .mode-group",
  )) {
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;
    surface.addEventListener(
      "pointermove",
      (event) => {
        if (
          document.documentElement.dataset.theme !== "glass" ||
          !motion.matches
        )
          return;
        pointerX = event.clientX;
        pointerY = event.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const rect = surface.getBoundingClientRect();
          surface.style.setProperty(
            "--glass-light-x",
            `${pointerX - rect.left}px`,
          );
          surface.style.setProperty(
            "--glass-light-y",
            `${pointerY - rect.top}px`,
          );
        });
      },
      { passive: true },
    );
    const clearHighlight = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      surface.style.removeProperty("--glass-light-x");
      surface.style.removeProperty("--glass-light-y");
    };
    surface.addEventListener("pointerleave", clearHighlight);
    motion.addEventListener("change", clearHighlight);
  }
}
