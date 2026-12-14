import fc from "fast-check";
import { launchDesktop } from "./desktop-launch.mjs";
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "quil-document-test-"));
const profile = path.join(root, "profile");
const launch = () => launchDesktop(profile);
const original = path.join(root, "source.txt");
const legacy = path.join(root, "legacy.txt");
const utf16 = path.join(root, "utf16.txt");
const note = path.join(root, "notes.md");
const outputDir = path.join(root, "copies");
const copy = path.join(outputDir, "copy.md");
const pixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=";
let app;
let failed = false;
async function closeDesktop() {
  if (!app) return;
  const child = app.process();
  if (child.exitCode !== null || child.signalCode !== null) return;
  let watchdog;
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => {
        watchdog = setTimeout(
          () =>
            reject(new Error("Native document smoke: Electron did not exit")),
          10_000,
        );
      }),
    ]);
  } catch (error) {
    child.kill("SIGKILL");
    throw error;
  } finally {
    clearTimeout(watchdog);
  }
}
try {
  await fs.mkdir(outputDir);
  await fs.writeFile(original, "first\r\nsecond\r\n");
  await fs.writeFile(legacy, Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  await fs.writeFile(
    utf16,
    Buffer.from("\ufeff中文\r\n文字", "utf16le").swap16(),
  );
  await fs.writeFile(
    note,
    "# Images\n\n![source](pixel.png)\n![missing](missing.png)\n",
  );
  await fs.writeFile(
    path.join(root, "pixel.png"),
    Buffer.from(pixel, "base64"),
  );
  app = await launch();
  let page = await app.firstWindow();
  const filename = () => page.locator("#filename");
  const open = async (file) => {
    await app.evaluate(({ dialog }, selection) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [selection],
      });
    }, file);
    await page.locator("#open").click();
  };
  const save = () => page.locator("#save").click();
  const saveEdited = async () => {
    await expect(filename()).toHaveAttribute("data-dirty", "true");
    await save();
    await expect(filename()).toHaveAttribute("data-dirty", "false");
  };
  const choose = (response) =>
    app.evaluate(({ dialog }, answer) => {
      dialog.showMessageBox = async () => ({ response: answer });
    }, response);

  const watched = path.join(root, "watched.txt"),
    rescued = path.join(root, "rescued.txt");
  await fs.writeFile(watched, "alpha\nbeta");
  await open(watched);
  await expect(filename()).toHaveText("watched.txt");
  const refocus = () =>
    page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await fs.writeFile(watched, "changed\nbeta");
  await refocus();
  await expect(page.locator(".cm-content")).toContainText("changed");
  await expect(filename()).toHaveAttribute("data-dirty", "false");
  await page.locator(".cm-content").press("End");
  await page.keyboard.type(" local");
  await fs.writeFile(watched, "remote");
  await refocus();
  await page.getByRole("button", { name: "查看差异" }).click();
  await expect(page.locator("#disk-diff pre").first()).toContainText("local");
  await expect(page.locator("#disk-diff pre").last()).toContainText("remote");
  await page.keyboard.press("Escape");
  await fs.rename(watched, watched + ".moved");
  await refocus();
  await expect(page.locator("#disk-label")).toContainText("移动或删除");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, rescued);
  await page.locator("#disk-copy").click();
  await expect(filename()).toHaveText("rescued.txt");
  assert.match(await fs.readFile(rescued, "utf8"), /local/);
  assert.equal(await fs.readFile(watched + ".moved", "utf8"), "remote");
  await expect(page.locator("#disk-notice")).toBeHidden();
  console.log(
    "PASS: external reload, dirty comparison, rename and rescue to a separate file",
  );
  await open(original);
  await expect(filename()).toHaveText("source.txt");
  await expect(page.locator("#encoding-status")).toHaveText("UTF-8 · CRLF");
  await open(legacy);
  await expect(page.locator("#toast")).toContainText("无法识别文本编码");
  await expect(filename()).toHaveText("source.txt");
  await page.locator(".cm-content").press("End");
  await page.keyboard.type("X");
  await saveEdited();
  await expect(filename()).toHaveText("source.txt");
  assert.equal(await fs.readFile(original, "utf8"), "first\r\nsecond\r\nX");
  assert.equal((await fs.readFile(legacy)).toString("hex"), "636166e9");
  await open(utf16);
  await expect(filename()).toHaveText("utf16.txt");
  await expect(page.locator("#encoding-status")).toHaveText("UTF-16BE · CRLF");
  await page.locator(".cm-content").press("End");
  await page.keyboard.type("X");
  await saveEdited();
  await expect(filename()).toHaveText("utf16.txt");
  assert.deepEqual(
    await fs.readFile(utf16),
    Buffer.from("\ufeff中文\r\n文字X", "utf16le").swap16(),
  );

  await page.locator(".cm-content").press("End");
  await page.keyboard.type(" unsaved");
  await expect(filename()).toHaveText("utf16.txt");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await closeDesktop();
  app = await launch();
  page = await app.firstWindow();
  await expect(filename()).toHaveText("utf16.txt");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await expect(page.locator(".cm-content")).toContainText("unsaved");
  await choose(2);
  await page.locator("#new").click();
  await expect(filename()).toHaveText("utf16.txt");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await fs.writeFile(utf16, "external change");
  await save();
  await expect(filename()).toHaveText("utf16.txt");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  assert.equal(await fs.readFile(utf16, "utf8"), "external change");

  await choose(1);
  await open(note);
  await expect(filename()).toHaveText("notes.md");
  await page.getByRole("radio", { name: "源码模式" }).click();
  await page.locator(".cm-content").press("End");
  await page.evaluate((png) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    for (const name of ["one.png", "two.png", "three.png"])
      data.items.add(new File([bytes], name, { type: "image/png" }));
    document.querySelector(".cm-content").dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, pixel);
  await expect(page.locator(".cm-content")).toContainText("![three.png]");
  assert.equal((await fs.readdir(path.join(root, "assets"))).length, 3);
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("created", "modified", "deleted"),
      fc.string({ maxLength: 80 }),
      async (scenario, contents) => {
        const folder = await fs.mkdtemp(
          path.join(root, "conflict-" + scenario),
        );
        const target = path.join(folder, "saved.md");
        if (scenario !== "created") await fs.writeFile(target, "before");
        await app.evaluate(({ dialog }, file) => {
          dialog.showSaveDialog = async () => ({
            canceled: false,
            filePath: file,
          });
          dialog.showMessageBox = () =>
            new Promise((resolve) => {
              globalThis.resumeQuilSave = () => {
                delete globalThis.resumeQuilSave;
                resolve({ response: 1 });
              };
            });
        }, target);
        await page.evaluate(() => {
          document.querySelector("#toast").textContent = "";
        });
        await page.keyboard.press("ControlOrMeta+Shift+s");
        await expect
          .poll(() => app.evaluate(() => !!globalThis.resumeQuilSave))
          .toBe(true);
        if (scenario === "deleted") await fs.unlink(target);
        else await fs.writeFile(target, "external:" + contents);
        await app.evaluate(() => globalThis.resumeQuilSave());
        await expect(page.locator("#toast")).toContainText("保存期间再次变化");
        if (scenario === "deleted")
          await assert.rejects(fs.stat(target), { code: "ENOENT" });
        else
          assert.equal(
            await fs.readFile(target, "utf8"),
            "external:" + contents,
          );
        await assert.rejects(fs.stat(path.join(folder, "pixel.png")), {
          code: "ENOENT",
        });
        assert.deepEqual(await fs.readdir(path.join(folder, "assets")), []);
        await expect(filename()).toContainText("notes.md");
      },
    ),
    {
      numRuns: 4,
      examples: [
        ["created", ""],
        ["modified", "中文"],
        ["deleted", ""],
      ],
    },
  );
  await choose(1);
  await app.evaluate(({ dialog }, selection) => {
    dialog.showSaveDialog = async () => ({
      canceled: false,
      filePath: selection,
    });
  }, copy);
  await page.locator("#more").click();
  await page.locator("#save-as").click();
  await expect(filename()).toHaveText("copy.md");
  assert.equal((await fs.readdir(path.join(outputDir, "assets"))).length, 3);
  assert.deepEqual(
    await fs.readFile(path.join(outputDir, "pixel.png")),
    Buffer.from(pixel, "base64"),
  );
  assert.match(await fs.readFile(copy, "utf8"), /!\[three\.png\]/);

  const site = path.join(root, "site");
  await fs.mkdir(site);
  await fs.copyFile(path.join(root, "pixel.png"), path.join(site, "html.png"));
  const css =
    '@import "https://quil-css-preview.invalid/external.css"; h1 { color: rgb(10, 20, 30) }';
  await fs.writeFile(path.join(site, "theme.css"), css);
  await fs.writeFile(
    path.join(root, "outside.css"),
    "h1 { color: purple !important; }",
  );
  const cssRequests = [];
  await page.route("https://quil-css-preview.invalid/**", (route) => {
    cssRequests.push(route.request().url());
    return route.abort();
  });
  const html = path.join(site, "demo.HTM");
  const htmlCopy = path.join(outputDir, "demo.html");
  const originalHtml =
    '<!DOCTYPE html>\r\n<html><head><link rel="stylesheet" href="theme.css"><link rel="stylesheet" href="../outside.css"></head><body><h1>Native HTML</h1><img alt="Local asset" src="html.png"><img alt="Outside asset" src="../pixel.png"><script>document.querySelector("h1").textContent = "ran"</script></body></html>';
  await fs.writeFile(html, originalHtml);
  await open(html);
  const preview = page.frameLocator("#preview iframe");
  await expect(preview.getByRole("heading")).toHaveText("Native HTML");
  assert.equal(
    await preview.locator("body").evaluate(() => typeof window.quil),
    "undefined",
  );
  await expect(preview.getByRole("heading")).toHaveCSS(
    "color",
    "rgb(10, 20, 30)",
  );
  await expect
    .poll(() =>
      preview.getByAltText("Local asset").evaluate((img) => img.naturalWidth),
    )
    .toBe(1);
  await expect(preview.getByAltText("Outside asset")).not.toHaveAttribute(
    "src",
    /./,
  );
  assert.deepEqual(cssRequests, []);
  await page.getByRole("button", { name: "纯享模式", exact: true }).click();
  await preview.getByRole("heading").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#toolbar")).toBeVisible();
  await page.locator(".cm-content").press("ControlOrMeta+a");
  await page.keyboard.insertText(
    originalHtml.replace(/\r\n/g, "\n") + "\n<!-- saved edit -->",
  );
  await expect(filename()).toHaveText("demo.HTM");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await saveEdited();
  await expect(filename()).toHaveText("demo.HTM");
  assert.equal(
    await fs.readFile(html, "utf8"),
    originalHtml + "\r\n<!-- saved edit -->",
  );

  await app.evaluate(({ dialog }, selection) => {
    dialog.showSaveDialog = async () => ({
      canceled: false,
      filePath: selection,
    });
  }, htmlCopy);
  await page.keyboard.press("ControlOrMeta+Shift+s");
  await expect(filename()).toHaveText("demo.html");
  assert.equal(
    await fs.readFile(htmlCopy, "utf8"),
    await fs.readFile(html, "utf8"),
  );
  assert.deepEqual(
    await fs.readFile(path.join(outputDir, "html.png")),
    Buffer.from(pixel, "base64"),
  );
  assert.equal(
    await fs.readFile(path.join(outputDir, "theme.css"), "utf8"),
    css,
  );
  await open(htmlCopy);
  await expect(preview.getByRole("heading")).toHaveText("Native HTML");
  const workspaceFiles = [
    { file: "tree.md", kind: "markdown", text: "# From the tree" },
    { file: "tree.txt", kind: "text", text: "Plain from the tree" },
    { file: "tree.json", kind: "json", text: '{\n  "ok": true\n}' },
    {
      file: "tree.HTM",
      kind: "html",
      text: '<h1>HTML from the tree</h1><img src="html.png" alt="Tree asset">',
    },
  ];
  for (const { file, text } of workspaceFiles)
    await fs.writeFile(path.join(site, file), text);
  await fs.writeFile(path.join(site, "ignore.js"), "ignored");
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, site);
  await page.locator("#open-folder").click();
  const treeEntry = (file) =>
    page.locator(`#file-tree button[data-path="${file}"]`);
  for (const { file, kind } of workspaceFiles) {
    await expect(treeEntry(file)).toBeVisible();
    await treeEntry(file).click();
    await expect(filename()).toHaveText(file);
    await expect(page.locator("#workspace")).toHaveAttribute(
      "data-format",
      kind,
    );
    await expect(treeEntry(file)).toHaveAttribute("aria-current", "page");
  }
  await expect(treeEntry("ignore.js")).toHaveCount(0);
  await expect(preview.getByRole("heading")).toHaveText("HTML from the tree");
  await expect
    .poll(() =>
      preview.getByAltText("Tree asset").evaluate((img) => img.naturalWidth),
    )
    .toBe(1);
  console.log(
    "PASS: workspace lists and opens Markdown, TXT, JSON and HTM in their respective editors",
  );

  console.log(
    "PASS: native HTM/HTML open, isolated CSS/JS preview, local image, CRLF source save and reopen",
  );

  console.log(
    "PASS: rejected decode preserves bound file, CRLF and UTF-16BE round trip, dirty restart, external-change protection, multi-image paste and Save As resources",
  );
  const recovery = path.join(profile, "recovery");
  const backup = path.join(profile, "recovery-test-backup");
  // Confirm the latest journal rename completed before simulating a storage failure.
  await expect
    .poll(async () => {
      const files = await fs.readdir(recovery);
      if (files.some((name) => name.endsWith(".tmp"))) return false;
      for (const name of files.filter((name) => name.endsWith(".json"))) {
        const record = JSON.parse(
          await fs.readFile(path.join(recovery, name), "utf8"),
        );
        if (record.payload.name === "tree.HTM") return true;
      }
      return false;
    })
    .toBe(true);
  await fs.rename(recovery, backup);
  await fs.writeFile(recovery, "Simulated recovery storage error", {
    flag: "wx",
  });
  await page.locator(".cm-content").press("End");
  await page.keyboard.type(" changed");
  await expect(filename()).toHaveText("tree.HTM");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (_window, options) => {
      if (!options.buttons?.includes("放弃并退出"))
        throw new Error("Missing recovery fallback");
      globalThis.quilClosePrompted = true;
      return { response: 3 };
    };
  });
  const attemptClose = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
  await attemptClose();
  await expect
    .poll(() => app.evaluate(() => globalThis.quilClosePrompted))
    .toBe(true);
  await expect(filename()).toHaveText("tree.HTM");
  await expect(filename()).toHaveAttribute("data-dirty", "true");
  await saveEdited();
  await expect(filename()).toHaveText("tree.HTM");
  const closed = page.waitForEvent("close");
  await attemptClose().catch(() => {});
  await closed;
  console.log(
    "PASS: saved document can quit with failed recovery; dirty document can cancel",
  );
} catch (error) {
  failed = true;
  console.error("Native document smoke failed:", error);
  throw error;
} finally {
  try {
    await closeDesktop();
  } catch (error) {
    if (!failed) throw error;
    console.error("Native document smoke cleanup failed:", error);
  } finally {
    await fs
      .rm(root, { recursive: true, force: true, maxRetries: 3 })
      .catch((error) => {
        if (!failed) throw error;
        console.error("Native document smoke cleanup failed:", error);
      });
  }
}
