import { launchDesktop } from "./desktop-launch.mjs";
import { expect } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const userData = await fs.mkdtemp(path.join(os.tmpdir(), "quil-desktop-test-"));
const workspaceDir = path.join(userData, "notes");
await fs.mkdir(path.join(workspaceDir, "chapters"), { recursive: true });
await fs.mkdir(path.join(workspaceDir, "assets"));
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=";
await fs.writeFile(
  path.join(workspaceDir, "assets", "pixel.png"),
  Buffer.from(png, "base64"),
);
await fs.writeFile(
  path.join(workspaceDir, "chapters", "child.md"),
  "# Child\n\n![child](../assets/pixel.png)",
);
const original = workspaceDir + "/original.md",
  fresh = userData + "/fresh.md",
  exported = userData + "/export.html";
await fs.writeFile(
  original,
  "# Native file\n\nOriginal content.\n\n![local](assets/pixel.png)\n",
);
const launch = () => launchDesktop(userData);
let app = await launch();
try {
  const page = await app.firstWindow();
  await page.waitForSelector(".cm-content");
  const menuVisible = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMenuBarVisible(),
    );
  await page.getByRole("button", { name: "纯享模式", exact: true }).click();
  await expect(page.locator("#toolbar")).toBeHidden();
  await expect(page.locator("#sidebar")).toBeHidden();
  if (process.platform !== "darwin") await expect.poll(menuVisible).toBe(false);
  await page.getByRole("button", { name: "退出纯享模式" }).click();
  await expect(page.locator("#toolbar")).toBeVisible();
  await expect(page.locator("#sidebar")).toBeVisible();
  if (process.platform !== "darwin") await expect.poll(menuVisible).toBe(true);

  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, workspaceDir);
  await page.locator("#open-folder").click();
  await page.locator("#quick-open").click();
  const quickInput = page.getByRole("combobox", { name: "快速打开" });
  await quickInput.fill("chapters child");
  await expect(page.locator("#navigation-results [role=option]")).toHaveCount(
    1,
  );
  await quickInput.press("Enter");
  await expect(
    page.locator('.tree-entry[data-path="chapters/child.md"]'),
  ).toHaveAttribute("aria-current", "page");
  await page.locator("#workspace-search").click();
  const searchInput = page.getByRole("combobox", { name: "搜索工作区" });
  await searchInput.fill("Original content");
  await expect(page.locator("#navigation-results [role=option]")).toHaveCount(
    1,
  );
  await searchInput.press("Enter");
  await expect(page.locator("#filename")).toHaveText("original.md");
  // The selection must survive activation of a real file via the sandboxed IPC bridge.
  await page.getByRole("radio", { name: "源码模式" }).click();
  await expect(page.locator("#position")).toContainText("行 3");
  await page.locator('.tree-entry[data-path="chapters/child.md"]').click();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.waitForFunction(
    () => document.querySelector("#preview img")?.naturalWidth === 1,
  );
  assert.equal(
    await page.locator("#preview img").getAttribute("data-local-src"),
    "../assets/pixel.png",
  );
  assert.equal(
    await page.evaluate(async () => {
      try {
        await window.quil.readImage("../../outside.png");
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, original);
  await page.locator("#open").click();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.waitForSelector("#preview h1");
  assert.equal(await page.locator("#preview h1").textContent(), "Native file");
  await page.getByRole("radio", { name: "源码模式" }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Saved edit.");
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "pasted.png", { type: "image/png" }));
    document.querySelector(".cm-content").dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, png);
  await page.waitForFunction(() =>
    document
      .querySelector(".cm-content")
      .textContent.includes("![pasted.png](assets/"),
  );
  const assets = await fs.readdir(path.join(workspaceDir, "assets"));
  assert.equal(assets.length, 2);
  await page.locator("#save").click();
  await page.waitForFunction(
    () => document.querySelector("#filename").dataset.dirty === "false",
  );
  assert.match(await fs.readFile(original, "utf8"), /Saved edit/);
  await page.locator("#new").click();
  await page.waitForFunction(
    () => document.querySelector("#filename").textContent === "未命名.md",
  );
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, fresh);
  await page.locator(".cm-content").click();
  await page.keyboard.type("# New document");
  await page.locator("#save").click();
  await page.waitForFunction(
    () => document.querySelector("#filename").textContent === "fresh.md",
  );
  assert.equal(await fs.readFile(fresh, "utf8"), "# New document");
  assert.match(await fs.readFile(original, "utf8"), /Saved edit/);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, exported);
  await page.locator("#more").click();
  await page.locator("#export-html").click();
  await page.waitForTimeout(200);
  assert.match(await fs.readFile(exported, "utf8"), /<h1>New document<\/h1>/);
  await page.locator("#more").click();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.screenshot({ path: "test-results/quil-desktop.png" });
  await page.locator('.tree-entry[data-path="original.md"]').click();
  await page.waitForFunction(
    () => document.querySelector("#preview img")?.naturalWidth === 1,
  );
  // Native format detection, lossless TXT save and explicit JSON write-back.
  for (const [filename, content] of [
    ["plain.txt", "# Literal heading\n**literal** 文本"],
    ["data.json", '{"big":12345678901234567890,"items":[1,2]}'],
  ]) {
    const file = path.join(workspaceDir, filename);
    await fs.writeFile(file, content);
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [target],
      });
    }, file);
    await page.locator("#open").click();
    await page.waitForFunction(
      (kind) => document.querySelector("#workspace").dataset.format === kind,
      filename.endsWith("json") ? "json" : "text",
    );
    assert.equal(await fs.readFile(file, "utf8"), content);
    await page.locator("#save").click();
    await page.waitForFunction(
      () => document.querySelector("#filename").dataset.dirty === "false",
    );
    const saved = await fs.readFile(file, "utf8");
    if (filename.endsWith("txt")) assert.equal(saved, content);
    else {
      assert.match(saved, /\n  "big": 12345678901234567890/);
      assert.match(saved, /\n  "items": \[/);
    }
  }
  await page.locator('.tree-entry[data-path="original.md"]').click();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.waitForFunction(
    () => document.querySelector("#preview img")?.naturalWidth === 1,
  );
  await page.locator("#more").click();
  await page
    .getByRole("group", { name: "主题", exact: true })
    .getByText("玻璃", { exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "glass");
  await page.keyboard.press("Escape");
  await app.close();
  app = await launch();
  const restored = await app.firstWindow();
  await expect(restored.locator("html")).toHaveAttribute("data-theme", "glass");
  await restored.waitForSelector('.tree-entry[data-path="original.md"]');
  await restored.waitForFunction(
    () => document.querySelector("#preview img")?.naturalWidth === 1,
  );
  assert.equal(
    await restored.locator("#filename").textContent(),
    "original.md",
  );
  console.log(
    "PASS: desktop bridge, workspace tree, relative/parent images, image paste assets, native save, new-document path isolation, HTML export, restart workspace/image recovery",
  );
} finally {
  await app.close();
  await fs.rm(userData, { recursive: true, force: true });
}

await import("./document-regression.mjs");
