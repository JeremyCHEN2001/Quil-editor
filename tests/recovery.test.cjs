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

test("startup distinguishes missing, degraded, unreadable and corrupt legacy slots", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quil-recover-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, "recovery"),
    j = new RecoveryJournal(dir);
  assert.equal(await j.recover(assert.fail), null);
  const old = { name: "旧草稿.md", text: "仍可恢复" };
  await j.write(old);
  const slot = path.join(dir, "draft-0.json");
  await fs.writeFile(slot, "truncated");
  let preserved;
  assert.deepEqual(
    await j.recover((fallback, backup) => {
      assert.deepEqual(fallback, old);
      preserved = backup;
      return "preserve";
    }),
    old,
  );
  assert.equal(
    await fs.readFile(path.join(preserved, "draft-0.json"), "utf8"),
    "truncated",
  );
  assert.deepEqual(await new RecoveryJournal(dir).recover(assert.fail), old);
  await j.clear();
  await fs.mkdir(slot);
  await fs.writeFile(path.join(dir, "draft-1.json"), "corrupt");
  assert.equal(
    await j.recover((fallback, backup) => {
      assert.equal(fallback, null);
      preserved = backup;
      return "preserve";
    }),
    null,
  );
  await j.write({ name: "new.md", text: "fresh" });
  assert.equal(
    await fs.readFile(path.join(preserved, "draft-1.json"), "utf8"),
    "corrupt",
  );
  const bytes = await fs.readFile(path.join(dir, "draft-1.json"));
  await fs.writeFile(path.join(dir, "draft-1.json"), "temporary");
  assert.equal(
    (
      await j.recover(async () => {
        await fs.writeFile(path.join(dir, "draft-1.json"), bytes);
        return "retry";
      })
    ).text,
    "fresh",
  );
});
