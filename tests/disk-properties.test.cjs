const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const fc = require("fast-check");
const { encode, decode } = require("../electron/text-file.cjs");
const { RecoveryJournal } = require("../electron/recovery.cjs");
const { scanWorkspace } = require("../electron/workspace-search.cjs");
const { Workspace } = require("../electron/workspace.cjs");

test("text codecs preserve supported Unicode, BOM and uniform line endings", () => {
  const line = fc
    .array(fc.constantFrom("a", "中", "😀", "\t", "e\u0301", ' " '), {
      maxLength: 16,
    })
    .map((a) => a.join(""));
  fc.assert(
    fc.property(
      fc.array(line, { minLength: 2, maxLength: 10 }),
      fc.constantFrom("UTF-8", "UTF-16LE", "UTF-16BE"),
      fc.boolean(),
      fc.constantFrom("\r", "\n", "\r\n"),
      (lines, encoding, bom, newline) => {
        const text = lines.join("\n"),
          format = { encoding, bom, newline };
        const bytes = encode(text, format);
        const decoded = decode(bytes, encoding);
        assert.equal(decoded.text, text);
        assert.deepEqual(decoded.format, { ...format, mixed: false });
        assert.deepEqual(encode(decoded.text, decoded.format), bytes);
      },
    ),
    { numRuns: 300 },
  );
});

test("journal reopen returns the latest completed write, or the previous write after slot damage", async (t) => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "quil-journal-properties-"),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.string(), { minLength: 2, maxLength: 8 }),
      fc.boolean(),
      async (texts, damage) => {
        const dir = await fs.mkdtemp(path.join(root, "case-")),
          j = new RecoveryJournal(dir);
        const drafts = texts.map((text, i) => ({ name: i + ".txt", text }));
        await Promise.all(drafts.map((d) => j.write(d)));
        if (damage)
          await fs.writeFile(
            path.join(dir, `draft-${texts.length % 2}.json`),
            "incomplete",
          );
        const opened = new RecoveryJournal(dir);
        assert.deepEqual(await opened.read(), drafts.at(damage ? -2 : -1));
        assert.equal(opened.degraded, damage);
        await opened.clear();
        assert.equal(await new RecoveryJournal(dir).read(), null);
      },
    ),
    { numRuns: 32 },
  );
});

test("search rejects ambiguous original context even when only one copy remains", async (t) => {
  const { locateHit } = await import("../src/search-position.ts");
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "quil-search-properties-"),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = new Workspace();
  await workspace.choose(root);
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("MD", "txt", "JSON", "htm", "HTML"),
      fc.array(fc.constantFrom("中", "a", "😀", " "), {
        minLength: 1,
        maxLength: 9,
      }),
      fc.integer({ min: 1, max: 6 }),
      async (ext, chars, copies) => {
        const padding = chars.join("").repeat(32),
          line = padding + "MATCH" + padding;
        const original = Array(copies).fill(line).join("\n"),
          file = path.join(root, "doc." + ext);
        await fs.writeFile(file, original);
        try {
          const { items } = await scanWorkspace(workspace, {
            kind: "content",
            query: "match",
          });
          assert.equal(items.length, copies);
          const changed = "prefix\n" + line;
          for (const hit of items) {
            assert.deepEqual(locateHit(original, original, hit.version, hit), {
              from: hit.offset,
              to: hit.offset + 5,
            });
            const from = changed.indexOf("MATCH");
            assert.deepEqual(
              locateHit(changed, changed, "changed-version", hit),
              copies === 1 ? { from, to: from + 5 } : null,
            );
          }
        } finally {
          await fs.unlink(file);
        }
      },
    ),
    { numRuns: 48 },
  );
});

test("native smoke launch isolates Node mode and respects packaged paths on each OS", async () => {
  const { launchOptions } = await import("../scripts/desktop-launch.mjs");
  fc.assert(
    fc.property(
      fc.string(),
      fc.boolean(),
      fc.constantFrom("win32", "darwin", "linux"),
      fc.boolean(),
      (flag, packaged, platform, ci) => {
        const env = {
          ELECTRON_RUN_AS_NODE: flag,
          EXAMPLE: "keep",
          ...(packaged ? { QUIL_EXECUTABLE: "path with space" } : {}),
          ...(ci ? { CI: "1" } : {}),
        };
        const options = launchOptions("/test profile", env, platform);
        assert.equal(env.ELECTRON_RUN_AS_NODE, flag);
        assert.equal(Object.hasOwn(options.env, "ELECTRON_RUN_AS_NODE"), false);
        assert.equal(options.env.EXAMPLE, "keep");
        assert.equal(options.executablePath, env.QUIL_EXECUTABLE);
        assert.deepEqual(options.args, [
          ...(packaged ? [] : ["."]),
          "--user-data-dir=/test profile",
          ...(ci && platform === "linux" ? ["--no-sandbox"] : []),
        ]);
      },
    ),
    { numRuns: 80 },
  );
});
