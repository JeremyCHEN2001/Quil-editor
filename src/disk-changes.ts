import { diffArrays } from "diff";
import type { TextFormat } from "./document-session";

export type DiskState =
  | { kind: "changed"; text: string; hash: string; format: TextFormat }
  | { kind: "missing" }
  | { kind: "unreadable"; message: string };

interface LineRange {
  start: number;
  count: number;
}

interface DiffHunk {
  local: LineRange;
  disk: LineRange;
}

export function compareDocuments(local: string, disk: string) {
  const localLines = local ? local.split("\n") : [];
  const diskLines = disk ? disk.split("\n") : [];
  let head = 0;
  let localTail = localLines.length;
  let diskTail = diskLines.length;
  while (
    head < localTail &&
    head < diskTail &&
    localLines[head] === diskLines[head]
  )
    head++;
  while (
    localTail > head &&
    diskTail > head &&
    localLines[localTail - 1] === diskLines[diskTail - 1]
  ) {
    localTail--;
    diskTail--;
  }
  const hunks: DiffHunk[] = [];
  if (localTail === head && diskTail === head)
    return { hunks, localLines, diskLines, coarse: false };

  const edits = diffArrays(
    localLines.slice(head, localTail),
    diskLines.slice(head, diskTail),
    { timeout: 140, maxEditLength: 2000 },
  );
  if (!edits) {
    // Keep the full changed spans inspectable when exact alignment is too costly.
    hunks.push({
      local: { start: head, count: localTail - head },
      disk: { start: head, count: diskTail - head },
    });
    return { hunks, localLines, diskLines, coarse: true };
  }
  let localLine = head;
  let diskLine = head;
  let hunk: DiffHunk | undefined;
  for (const edit of edits) {
    const { count, added, removed } = edit;
    if (added || removed) {
      if (!hunk) {
        hunk = {
          local: { start: localLine, count: 0 },
          disk: { start: diskLine, count: 0 },
        };
        hunks.push(hunk);
      }
      if (added) hunk.disk.count += count;
      else hunk.local.count += count;
    } else hunk = undefined;
    if (!added) localLine += count;
    if (!removed) diskLine += count;
  }
  return { hunks, localLines, diskLines, coarse: false };
}

export function describeLines({ start, count }: LineRange) {
  if (!count) return `第 ${start + 1} 行前`;
  if (count === 1) return `第 ${start + 1} 行`;
  return `第 ${start + 1}–${start + count} 行`;
}
