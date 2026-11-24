const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { Workspace } = require("../electron/workspace.cjs");
const { scanWorkspace } = require("../electron/workspace-search.cjs");

test("workspace search reads four formats, UTF16 and literal queries with exact Unicode positions", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "quil-search-"));
  try {
    await fs.mkdir(path.join(base, "nested"));
    await fs.mkdir(path.join(base, ".hidden"));
    await fs.mkdir(path.join(base, "node_modules"));
    await fs.writeFile(
      path.join(base, "a.md"),
      "# Title\r\nİ 中文 a.b a.b\r\n",
    );
    await fs.writeFile(
      path.join(base, "b.txt"),
      Buffer.from("\ufeff中文 A.B", "utf16le"),
    );
    await fs.writeFile(path.join(base, "nested", "c.json"), '{"a.b":1}');
    await fs.writeFile(path.join(base, "nested", "d.HTML"), "<b>a.b</b>");
    await fs.writeFile(path.join(base, "skip.js"), "a.b");
    await fs.writeFile(path.join(base, ".hidden", "hidden.md"), "a.b");
    await fs.writeFile(path.join(base, "node_modules", "hidden.md"), "a.b");
    if (process.platform !== "win32")
      await fs.symlink(os.tmpdir(), path.join(base, "outside"));
    const workspace = new Workspace();
    await workspace.choose(base);
    const files = await scanWorkspace(workspace, { kind: "files" });
    assert.equal(files.items.length, 4);
    const matches = await scanWorkspace(workspace, {
      kind: "content",
      query: "a.b",
    });
    assert.equal(matches.items.length, 5);
    assert.deepEqual(
      matches.items
        .slice(0, 2)
        .map(({ line, column, offset, ordinal }) => ({
          line,
          column,
          offset,
          ordinal,
        })),
      [
        { line: 2, column: 6, offset: 13, ordinal: 0 },
        { line: 2, column: 10, offset: 17, ordinal: 1 },
      ],
    );
    assert.equal(matches.items[2].match, "A.B");
    assert.equal(matches.skipped, 0);
    assert.equal(matches.limited, false);
    assert.equal(
      (await scanWorkspace(workspace, { kind: "content", query: "axb" })).items
        .length,
      0,
    );
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("search reports caps and unreadable encodings and supports cancellation", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quil-search-limits-"));
  try {
    await fs.writeFile(path.join(root, "a.txt"), "needle needle needle");
    await fs.writeFile(path.join(root, "b.txt"), Buffer.from([0xff, 0xff]));
    const workspace = new Workspace();
    await workspace.choose(root);
    const request = { kind: "content", query: "needle" };
    const limited = await scanWorkspace(workspace, request, undefined, {
      results: 2,
    });
    assert.equal(limited.items.length, 2);
    assert.equal(limited.limited, true);
    const all = await scanWorkspace(workspace, request);
    assert.equal(all.skipped, 1);
    assert.equal(
      (await scanWorkspace(workspace, request, undefined, { fileBytes: 4 }))
        .skipped,
      2,
    );
    assert.equal(
      (await scanWorkspace(workspace, request, undefined, { totalBytes: 1 }))
        .limited,
      true,
    );
    assert.equal(
      (
        await scanWorkspace(workspace, { kind: "files" }, undefined, {
          files: 1,
        })
      ).limited,
      true,
    );
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () => scanWorkspace(workspace, request, controller.signal),
      { name: "AbortError" },
    );
    await assert.rejects(() =>
      scanWorkspace(workspace, { kind: "content", query: "a\nb" }),
    );
    await assert.rejects(() => scanWorkspace(new Workspace(), request));
    assert.equal(
      (await scanWorkspace(workspace, { kind: "content", query: " " })).items
        .length,
      0,
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
