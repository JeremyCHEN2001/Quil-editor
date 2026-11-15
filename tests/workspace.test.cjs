const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { Workspace } = require("../electron/workspace.cjs");
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=";
test("workspace tree, canonical path boundary, image imports and resource resolution", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "quil-workspace-"));
  try {
    const root = path.join(base, "notes");
    await fs.mkdir(path.join(root, "chapters"), { recursive: true });
    await fs.mkdir(path.join(root, "assets"));
    await fs.writeFile(path.join(root, "note.md"), "# note");
    await fs.writeFile(path.join(root, "page.HTM"), "<h1>HTML</h1>");
    await fs.writeFile(path.join(root, "chapters", "child.md"), "# child");
    await fs.writeFile(
      path.join(root, "assets", "空 格.png"),
      Buffer.from(png.split(",")[1], "base64"),
    );
    await fs.writeFile(path.join(root, "secret.js"), "ignored");
    await fs.writeFile(
      path.join(base, "outside.png"),
      Buffer.from(png.split(",")[1], "base64"),
    );
    const workspace = new Workspace();
    const tree = await workspace.choose(root);
    assert.deepEqual(
      tree.entries.map((e) => e.name),
      ["assets", "chapters", "note.md", "page.HTM"],
    );
    assert.equal(
      await workspace.document("page.HTM"),
      path.join(await fs.realpath(root), "page.HTM"),
    );
    assert.equal(
      (await workspace.list("chapters"))[0].path,
      "chapters/child.md",
    );
    assert.equal(
      await workspace.image(
        "../assets/%E7%A9%BA%20%E6%A0%BC.png",
        path.join(root, "chapters", "child.md"),
      ),
      png,
    );
    await assert.rejects(() => workspace.resolve("../outside.png"));
    await assert.rejects(() =>
      workspace.image("../outside.png", path.join(root, "note.md")),
    );
    await assert.rejects(() =>
      workspace.image("file:///etc/passwd", path.join(root, "note.md")),
    );
    await assert.rejects(() => workspace.document("secret.js"));
    const imported = await workspace.importImage(
      png,
      path.join(root, "note.md"),
    );
    assert.match(imported, /^assets\/[\w-]+\.png$/);
    assert.equal(
      await workspace.image(imported, path.join(root, "note.md")),
      png,
    );
    assert.equal(await workspace.importImage(png, null), png);
    if (process.platform !== "win32") {
      await fs.symlink(
        path.join(base, "outside.png"),
        path.join(root, "assets", "escape.png"),
      );
      await assert.rejects(() =>
        workspace.image("assets/escape.png", path.join(root, "note.md")),
      );
    }
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});
