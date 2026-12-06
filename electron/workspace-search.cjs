const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const { Workspace } = require("./workspace.cjs");
const { decode } = require("./text-file.cjs");

// Bounded, read-only scans. Snapshot the root so a folder change cannot mix results.
async function scanWorkspace(workspace, request, signal, limits = {}) {
  if (!workspace.root) throw Error("请先打开工作文件夹。");
  if (!request || !["files", "content"].includes(request.kind))
    throw Error("搜索类型无效");
  const query = typeof request.query === "string" ? request.query.trim() : "";
  if (query.length > 256 || /[\r\n]/.test(query))
    throw Error("请输入 256 字符以内的单行关键词。");
  const result = { items: [], limited: false, skipped: 0, scanned: 0 };
  if (request.kind === "content" && !query) return result;
  const cap = {
    files: 5000,
    directories: 2000,
    results: 100,
    fileBytes: 2 * 1024 * 1024,
    totalBytes: 32 * 1024 * 1024,
    milliseconds: 5000,
    ...limits,
  };
  const scoped = new Workspace();
  scoped.root = workspace.root;
  const matcher = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "giu",
  );
  const queue = [""];
  const started = Date.now();
  let bytes = 0;
  const check = () => {
    signal?.throwIfAborted();
    if (Date.now() - started >= cap.milliseconds) result.limited = true;
    return result.limited;
  };
  scan: for (let dir = 0; dir < queue.length; dir++) {
    if (check()) break;
    let entries;
    try {
      entries = await scoped.list(queue[dir]);
    } catch {
      result.skipped++;
      continue;
    }
    for (const entry of entries) {
      if (check()) break scan;
      if (entry.directory) {
        if (queue.length >= cap.directories) {
          result.limited = true;
          break scan;
        }
        queue.push(entry.path);
        continue;
      }
      if (result.scanned >= cap.files) {
        result.limited = true;
        break scan;
      }
      result.scanned++;
      if (request.kind === "files") {
        result.items.push(entry);
        continue;
      }
      let text;
      try {
        const file = await scoped.document(entry.path);
        // Read at most the per-file cap even if the file grows after stat.
        const handle = await fs.open(file, "r");
        try {
          const stat = await handle.stat();
          if (!stat.isFile() || stat.size > cap.fileBytes) {
            result.skipped++;
            continue;
          }
          if (bytes + stat.size > cap.totalBytes) {
            result.limited = true;
            break scan;
          }
          const buffer = Buffer.alloc(
            Math.min(cap.fileBytes + 1, stat.size + 1),
          );
          let read = 0;
          while (read < buffer.length) {
            const chunk = await handle.read(
              buffer,
              read,
              buffer.length - read,
              null,
            );
            if (!chunk.bytesRead) break;
            read += chunk.bytesRead;
          }
          bytes += read;
          if (read > cap.fileBytes || read > stat.size) {
            result.skipped++;
            continue;
          }
          text = decode(buffer.subarray(0, read)).text;
        } finally {
          await handle.close();
        }
      } catch {
        result.skipped++;
        continue;
      }
      const uniqueness = new Map();
      let version;
      let offset = 0,
        ordinal = 0,
        line = 0;
      for (const lineText of text.split("\n")) {
        line++;
        matcher.lastIndex = 0;
        for (const match of lineText.matchAll(matcher)) {
          version ??= createHash("sha256").update(text).digest("hex");
          const start = offset + match.index;
          const end = start + match[0].length;
          const before = text.slice(Math.max(0, start - 32), start);
          const after = text.slice(end, end + 32);
          const context = before + match[0] + after;
          if (!uniqueness.has(context)) {
            const first = text.indexOf(context);
            uniqueness.set(context, !text.includes(context, first + 1));
          }
          result.items.push({
            version,
            before,
            after,
            uniqueContext: uniqueness.get(context),
            ...entry,
            line,
            column: match.index + 1,
            offset: offset + match.index,
            ordinal: ordinal++,
            match: match[0],
            query,
            excerpt: lineText.slice(
              Math.max(0, match.index - 50),
              match.index + query.length + 100,
            ),
          });
          if (result.items.length >= cap.results) {
            result.limited = true;
            break scan;
          }
        }
        offset += lineText.length + 1;
        if (check()) break scan;
      }
    }
  }
  signal?.throwIfAborted();
  return result;
}
module.exports = { scanWorkspace };
