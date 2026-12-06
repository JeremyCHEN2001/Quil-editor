const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const fc = require("fast-check");

test("release upload requires a draft and every non-empty installer for the runner", async (t) => {
  const script = await fs.readFile(
    path.join(__dirname, "../scripts/upload-installers.sh"),
    "utf8",
  );
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "quil-release-properties-"),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bash =
    process.platform === "win32"
      ? path.join(process.env.ProgramFiles, "Git", "bin", "bash.exe")
      : "bash";
  const assets = {
    macOS: ["mac-arm64.dmg", "mac-arm64.zip", "mac-x64.dmg", "mac-x64.zip"],
    Windows: ["win-x64.exe"],
    Linux: ["linux-x64.AppImage"],
  };
  // Exercise the workflow's actual shell command while substituting its sole remote service.
  const fakeGh =
    'gh() { case "$1 $2" in "release view") echo "$IS_DRAFT";; "release upload") printf "%s\\n" "$@" > uploaded.txt;; *) return 1;; esac; }\n';
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("macOS", "Linux", "Windows"),
      fc.boolean(),
      fc.constantFrom("ready", "empty", "missing", "directory"),
      fc.nat({ max: 999 }),
      async (platform, draft, condition, patch) => {
        const dir = await fs.mkdtemp(path.join(root, "case-"));
        await fs.mkdir(path.join(dir, "release"));
        const version = "1.0." + patch + "-rc.1";
        const files = assets[platform].map(
          (suffix) => "release/Quil-" + version + "-" + suffix,
        );
        for (const [i, file] of files.entries()) {
          if (i === files.length - 1 && condition === "missing") continue;
          if (i === files.length - 1 && condition === "directory") {
            await fs.mkdir(path.join(dir, file));
            continue;
          }
          await fs.writeFile(
            path.join(dir, file),
            i === files.length - 1 && condition === "empty" ? "" : "installer",
          );
        }
        const run = spawnSync(bash, [], {
          cwd: dir,
          input: fakeGh + script,
          env: {
            ...process.env,
            RUNNER_OS: platform,
            RELEASE_TAG: "v" + version,
            IS_DRAFT: String(draft),
          },
          encoding: "utf8",
        });
        if (run.error) throw run.error;
        if (draft && condition === "ready") {
          assert.equal(run.status, 0, run.stderr);
          assert.deepEqual(
            (await fs.readFile(path.join(dir, "uploaded.txt"), "utf8"))
              .trim()
              .split(/\r?\n/),
            ["release", "upload", "v" + version, ...files, "--clobber"],
          );
        } else {
          assert.notEqual(run.status, 0);
          await assert.rejects(fs.stat(path.join(dir, "uploaded.txt")), {
            code: "ENOENT",
          });
        }
      },
    ),
    {
      numRuns: 24,
      examples: [
        ["macOS", true, "ready", 0],
        ["macOS", false, "ready", 0],
        ["Linux", true, "directory", 0],
        ["Linux", true, "ready", 1],
        ["Windows", true, "ready", 2],
      ],
    },
  );
});
