(() => {
  if (window.parent === window) return;
  const state = JSON.parse(
    document.querySelector('meta[name="quil-preview-state"]').content,
  );
  const send = (type, data = {}) =>
    window.parent.postMessage({ type, id: state.id, ...data }, "*");

  addEventListener("keydown", (event) => {
    if (
      event.isTrusted &&
      !event.isComposing &&
      !event.defaultPrevented &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "f"
    ) {
      event.preventDefault();
      send("quil-preview-find");
    }
    if (
      event.key === "Escape" &&
      !event.isComposing &&
      !event.defaultPrevented
    ) {
      send("quil-preview-escape");
    }
  });
  addEventListener(
    "load",
    () => {
      window.scrollTo({ left: state.x, top: state.y, behavior: "instant" });
      addEventListener(
        "scroll",
        () =>
          send("quil-preview-scroll", {
            x: window.scrollX,
            y: window.scrollY,
          }),
        { passive: true },
      );
      send("quil-preview-scroll", { x: window.scrollX, y: window.scrollY });
    },
    { once: true },
  );
})();
