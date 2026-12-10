import fc from "fast-check";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".cm-content")).toBeVisible();
});

test("HTML opens highlighted, previews unsaved edits and downloads original source", async ({
  page,
}) => {
  const initial =
    '<!doctype html><html lang="en"><head><style>h1 { color: rgb(1, 2, 3); }</style></head><body><h1 title="example">Before</h1></body></html>';
  await page.locator("#file-input").setInputFiles({
    name: "Example.HTML",
    mimeType: "text/html",
    buffer: Buffer.from(initial),
  });
  const preview = page.frameLocator("#preview iframe");
  await expect(preview.getByRole("heading")).toHaveText("Before");
  await expect(preview.getByRole("heading")).toHaveCSS("color", "rgb(1, 2, 3)");
  await expect(page.getByLabel("文档格式")).toHaveValue("html");
  const source = page.locator(".cm-content");
  await expect(
    source.locator("span[class]").getByText("h1", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    source.locator("span[class]").getByText('"example"', { exact: true }),
  ).toBeVisible();
  await expect(page.locator("#sync-label")).toBeHidden();

  const edited = '<section style="color: blue"><h2>Unsaved edit</h2></section>';
  await source.press("ControlOrMeta+a");
  await page.keyboard.insertText(edited);
  await expect(preview.getByRole("heading")).toHaveText("Unsaved edit");
  await expect(preview.getByRole("heading")).toHaveCSS(
    "color",
    "rgb(0, 0, 255)",
  );
  await expect(page.locator("#filename")).toHaveText("Example.HTML");
  await expect(page.locator("#filename")).toHaveAttribute("data-dirty", "true");

  await page.getByRole("radio", { name: "源码模式" }).click();
  await expect(page.locator("#preview iframe")).toHaveCount(0);
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await expect(preview.getByRole("heading")).toHaveText("Unsaved edit");
  await page.getByRole("radio", { name: "预览模式" }).click();
  await expect(page.locator("#editor-pane")).toBeHidden();
  await expect(preview.getByRole("heading")).toHaveText("Unsaved edit");
  await expect(page.locator("#preview iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts",
  );
  await page.getByRole("radio", { name: "源码模式" }).click();
  await expect(source).toBeVisible();
  await source.press("ControlOrMeta+z");
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await expect(preview.getByRole("heading")).toHaveText("Before");
  const download = page.waitForEvent("download");
  await page.locator("#save").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Example.HTML");
  expect(await readFile((await file.path())!, "utf8")).toBe(initial);
});

test("static preview blocks scripts, navigation and requests from author HTML and CSS", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("https://quil-preview.invalid/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const source = `<!doctype html><html style="background-image:url(https://quil-preview.invalid/root.png)">
<head id="author-head">
<meta http-equiv="refresh" content="0;url=https://quil-preview.invalid/refresh">
<link rel="stylesheet" href="https://quil-preview.invalid/linked.css">
<style>@import "https://quil-preview.invalid/style.css";
#content { color: green; background-image: url(https://quil-preview.invalid/bg.png) }</style>
</head><body>
<h1 id="content">Safe</h1><a href="https://quil-preview.invalid/link">Link</a>
<form action="https://quil-preview.invalid/form"><button>Submit</button></form>
<img src="https://quil-preview.invalid/image.png" srcset="https://quil-preview.invalid/srcset.png 2x" onerror="document.title='ran'">
<iframe src="https://quil-preview.invalid/iframe"></iframe>
<script>document.querySelector('h1').textContent = 'ran'</script>
</body></html>`;
  await page.locator("#file-input").setInputFiles({
    name: "unsafe.htm",
    mimeType: "text/html",
    buffer: Buffer.from(source),
  });
  const host = page.locator("#preview iframe");
  const preview = page.frameLocator("#preview iframe");
  await expect(host).toHaveAttribute("sandbox", "allow-scripts");
  await expect(preview.getByRole("heading")).toHaveText("Safe");
  await expect(preview.getByRole("heading")).toHaveCSS(
    "color",
    "rgb(0, 128, 0)",
  );
  await expect(
    preview.locator(
      "script:not([data-quil-preview-bridge]), iframe, link, [onerror], [srcset], form[action]",
    ),
  ).toHaveCount(0);
  await preview.getByText("Link", { exact: true }).click();
  await preview.getByRole("button", { name: "Submit" }).click();
  await expect(preview.getByRole("heading")).toHaveText("Safe");
  expect(requests).toEqual([]);
});

test("a new HTML file uses the split layout without changing the Markdown view preference", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "即时编辑模式" }).click();
  await page.locator("#new").click();
  await page.getByLabel("文档格式").selectOption("html");
  await expect(page.locator("#filename")).toHaveText("未命名.html");
  await expect(page.locator("#filename")).toHaveAttribute("data-dirty", "true");
  await expect(page.getByRole("radio", { name: "分屏模式" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("radio", { name: "源码模式" }).click();
  await page.getByLabel("文档格式").selectOption("markdown");
  await expect(page.getByRole("radio", { name: "即时编辑模式" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.locator("#preview iframe")).toHaveCount(0);
});

test("paused HTML preview keeps its scroll position until manually refreshed", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 730 }), async (offset) => {
      const source = '<h1>Before</h1><p style="height:1600px">Long page</p>';
      await page.locator("#file-input").setInputFiles({
        name: "long.html",
        mimeType: "text/html",
        buffer: Buffer.from(source),
      });
      await page.getByRole("radio", { name: "分屏模式" }).click();
      const preview = page.frameLocator("#preview iframe");
      await expect(preview.getByRole("heading")).toHaveText("Before");
      await preview
        .locator("body")
        .evaluate((_body, y) => window.scrollTo(0, y), offset);
      await page.getByRole("button", { name: "暂停自动刷新" }).click();
      await page.locator(".cm-content").press("ControlOrMeta+a");
      await page.keyboard.insertText(source.replace("Before", "After"));
      await expect(page.locator("#preview-label")).toContainText(
        "有未预览修改",
      );
      await expect(preview.getByRole("heading")).toHaveText("Before");
      expect(await preview.locator("body").evaluate(() => window.scrollY)).toBe(
        offset,
      );
      await page.getByRole("button", { name: "刷新预览" }).click();
      await expect(preview.getByRole("heading")).toHaveText("After");
      await expect
        .poll(() => preview.locator("body").evaluate(() => window.scrollY))
        .toBe(offset);
      await expect(
        page.getByRole("button", { name: "恢复自动刷新" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "恢复自动刷新" }).click();
    }),
    { numRuns: 5, examples: [[500]] },
  );
});

test("HTML find reveals source and focuses the search box from toolbar, palette or preview", async ({
  page,
}) => {
  await page.locator("#file-input").setInputFiles({
    name: "find.html",
    mimeType: "text/html",
    buffer: Buffer.from("<h1>Find this</h1>"),
  });
  for (const entry of ["toolbar", "palette", "iframe"]) {
    await page.getByRole("radio", { name: "预览模式" }).click();
    if (entry === "toolbar") await page.locator("#search").click();
    if (entry === "palette") {
      await page.keyboard.press("ControlOrMeta+k");
      await page.locator("#navigation-query").fill("查找与替换");
      await page.locator("#navigation-results [role=option]").click();
    }
    if (entry === "iframe") {
      await page.frameLocator("#preview iframe").getByRole("heading").click();
      await page.keyboard.press("ControlOrMeta+f");
    }
    const field = page.locator(".cm-search input[name=search]");
    await expect(field).toBeFocused();
    await expect(page.locator("#editor-pane")).toBeVisible();
    await field.press("Escape");
  }
});
