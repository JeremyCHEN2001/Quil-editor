import { compareDocuments, describeLines } from "./disk-changes";

export function setupDiskDiffDialog(dialog: HTMLDialogElement) {
  dialog.setAttribute("aria-labelledby", "disk-diff-title");
  dialog.innerHTML = `<h2 id="disk-diff-title">文件差异</h2>
    <p id="diff-summary"></p>
    <div class="diff-controls" hidden>
      <button type="button" id="diff-prev">上一处差异</button>
      <select id="diff-jump" aria-label="跳到差异"></select>
      <button type="button" id="diff-next">下一处差异</button>
    </div>
    <div class="diff-pages" hidden>
      <label>片段 <input id="diff-page" type="number" min="1" step="1"></label>
      <span id="diff-page-count"></span>
    </div>
    <div class="diff-panes" hidden>
      <section><h3>当前编辑内容</h3><p class="diff-lines"></p><pre tabindex="0"></pre></section>
      <section><h3>磁盘版本</h3><p class="diff-lines"></p><pre tabindex="0"></pre></section>
    </div>
    <form method="dialog"><button autofocus>返回编辑</button></form>`;

  const summary = dialog.querySelector("#diff-summary")!;
  const controls = dialog.querySelector<HTMLElement>(".diff-controls")!;
  const panes = dialog.querySelector<HTMLElement>(".diff-panes")!;
  const labels = panes.querySelectorAll(".diff-lines");
  const excerpts = panes.querySelectorAll("pre");
  const jump = dialog.querySelector<HTMLSelectElement>("#diff-jump")!;
  const previous = dialog.querySelector<HTMLButtonElement>("#diff-prev")!;
  const next = dialog.querySelector<HTMLButtonElement>("#diff-next")!;
  const pages = dialog.querySelector<HTMLElement>(".diff-pages")!;
  const pageInput = dialog.querySelector<HTMLInputElement>("#diff-page")!;
  const pageCount = dialog.querySelector("#diff-page-count")!;
  const windowSize = 160;
  let comparison: ReturnType<typeof compareDocuments>;
  let page = 1;

  function showHunk() {
    const index = jump.selectedIndex;
    const { local, disk } = comparison.hunks[index];
    previous.disabled = index === 0;
    next.disabled = index === comparison.hunks.length - 1;
    const totalPages = Math.ceil(
      Math.max(local.count, disk.count) / windowSize,
    );
    pages.hidden = totalPages <= 1;
    pageCount.textContent = `共 ${totalPages} 段`;
    pageInput.value = String(page);
    pageInput.max = String(totalPages);

    const offset = (page - 1) * windowSize;
    for (const [side, range, lines] of [
      [0, local, comparison.localLines],
      [1, disk, comparison.diskLines],
    ] as const) {
      const count = Math.max(0, Math.min(windowSize, range.count - offset));
      const start = range.start + offset;
      labels[side].textContent = count
        ? describeLines({ start, count })
        : describeLines(range);
      excerpts[side].textContent = count
        ? lines.slice(start, start + count).join("\n")
        : "（此处无内容）";
      excerpts[side].scrollTop = 0;
    }
  }
  function goToHunk(index: number) {
    jump.selectedIndex = index;
    page = 1;
    showHunk();
  }
  jump.onchange = () => goToHunk(jump.selectedIndex);
  previous.onclick = () => goToHunk(jump.selectedIndex - 1);
  next.onclick = () => goToHunk(jump.selectedIndex + 1);
  pageInput.onchange = () => {
    page = Math.max(
      1,
      Math.min(Number(pageInput.max), Math.trunc(pageInput.valueAsNumber || 1)),
    );
    showHunk();
  };

  return (local: string, disk: string) => {
    comparison = compareDocuments(local, disk);
    const { hunks, coarse } = comparison;
    summary.textContent = coarse
      ? "变化范围较大，按片段显示完整差异范围。"
      : hunks.length
        ? `共 ${hunks.length} 处差异`
        : "文本相同，文件编码或换行可能已变。";
    controls.hidden = hunks.length <= 1;
    panes.hidden = !hunks.length;
    pages.hidden = true;
    jump.replaceChildren(
      ...hunks.map(
        ({ local, disk }, index) =>
          new Option(
            `差异 ${index + 1} · 当前 ${describeLines(local)} / 磁盘 ${describeLines(disk)}`,
          ),
      ),
    );
    if (hunks.length) goToHunk(0);
  };
}
