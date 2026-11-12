const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { RecoveryJournal } = require("../electron/recovery.cjs");
test("durable recovery serializes writes and falls back from a corrupted latest slot", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quil-journal-"));
  try {
    const j = new RecoveryJournal(root);
    await Promise.all([
      j.write({ text: "first", name: "a.md" }),
      j.write({ text: "second", name: "a.md" }),
      j.write({ text: "third", name: "a.md" }),
    ]);
    assert.equal((await new RecoveryJournal(root).read()).text, "third");
    await fs.writeFile(path.join(root, "draft-1.json"), "truncated");
    const recovered = new RecoveryJournal(root);
    assert.equal((await recovered.read()).text, "second");
    await recovered.write({ text: "next", name: "a.md" });
    assert.equal((await new RecoveryJournal(root).read()).text, "next");
    await recovered.clear();
    assert.equal(await recovered.read(), null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
