import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

test("browser workspace explains single-file editing without dead-end actions", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("浏览器版", { exact: true })).toBeVisible();
  await expect(page.locator(".workspace-hint")).toBeVisible();
  await expect(page.locator(".workspace-hint")).toContainText("编辑单个文件");
  await expect(
    page.getByRole("button", { name: /快速打开|搜索工作区|打开文件夹/ }),
  ).toHaveCount(0);
  for (const name of [
    "新建文档",
    "加粗",
    "斜体",
    "插入链接",
    "行内代码",
    "查找与替换",
  ]) {
    await expect(
      page.locator("#toolbar").getByRole("button", { name, exact: true }),
    ).toBeVisible();
  }
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("option", { name: /打开文件/ })).toBeVisible();
  await expect(
    page.getByRole("option", { name: /快速打开|搜索工作区|打开文件夹/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("浏览器版", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^下载（/ })).toBeInViewport();
});

for (const [ext, mime, source, platform, shortcut, key] of [
  ["md", "text/markdown", "# 待办", "Linux x86_64", "Ctrl+S", "Control+s"],
  ["txt", "text/plain", "文本", "Win32", "Ctrl+S", "Control+s"],
  [
    "json",
    "application/json",
    '{\n  "text": "原文"\n}',
    "MacIntel",
    "⌘S",
    "Meta+s",
  ],
  ["html", "text/html", "<p>草稿</p>", "Linux x86_64", "Ctrl+S", "Control+s"],
]) {
  test(`open and download ${ext} with original bytes and MIME (${platform})`, async ({
    page,
  }) => {
    await page.addInitScript((platform) => {
      Object.defineProperty(navigator, "platform", { value: platform });
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob instanceof Blob)
          document.documentElement.dataset.lastBlobType = blob.type;
        return create(blob);
      };
    }, platform);
    await page.goto("/");
    const name = "文档." + ext;
    const chooser = page.waitForEvent("filechooser");
    await page.locator("#open").click();
    await (
      await chooser
    ).setFiles({ name, mimeType: mime, buffer: Buffer.from(source) });
    await expect(page.locator("#document-name")).toHaveText(name);
    const action = page.getByRole("button", { name: `下载（${shortcut}）` });
    await expect(action).toHaveAttribute(
      "aria-keyshortcuts",
      key.startsWith("Meta") ? "Meta+S" : "Control+S",
    );
    const waiting = page.waitForEvent("download");
    if (ext === "html") await action.click();
    else await page.keyboard.press(key);
    const download = await waiting;
    expect(download.suggestedFilename()).toBe(name);
    expect(await readFile((await download.path())!, "utf8")).toBe(source);
    await expect(page.locator("html")).toHaveAttribute(
      "data-last-blob-type",
      mime,
    );
    await expect(page.locator("#toast")).toHaveText("已发起下载");
    await expect(page.locator("#save-status")).toHaveText("草稿已保存在此设备");
  });
}
