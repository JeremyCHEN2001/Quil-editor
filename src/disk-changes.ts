import type { TextFormat } from "./document-session";
export type DiskState =
  | { kind: "changed"; text: string; hash: string; format: TextFormat }
  | { kind: "missing" }
  | { kind: "unreadable"; message: string };

// Show the changed span in each snapshot, including its first differing line.
export function compareDocuments(local: string, disk: string) {
  const a = local.split("\n"),
    b = disk.split("\n");
  let first = 0,
    lastA = a.length,
    lastB = b.length;
  while (first < lastA && first < lastB && a[first] === b[first]) first++;
  while (lastA > first && lastB > first && a[lastA - 1] === b[lastB - 1]) {
    lastA--;
    lastB--;
  }
  const excerpt = (lines: string[], end: number) => {
    if (first === end) return "（此处无内容）";
    const shown = lines.slice(first, Math.min(first + 160, end)).join("\n");
    return (
      shown.slice(0, 16000) +
      (end - first > 160 || shown.length > 16000 ? "\n…（仅显示开头片段）" : "")
    );
  };
  return {
    summary:
      first === a.length && first === b.length
        ? "文本相同，文件编码或换行可能已变。"
        : `首处差异在第 ${first + 1} 行`,
    local: excerpt(a, lastA),
    disk: excerpt(b, lastB),
  };
}
