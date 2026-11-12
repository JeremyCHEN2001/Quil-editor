import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.setMode("source");
    q.view.dispatch({
      changes: {
        from: 0,
        to: q.view.state.doc.length,
        insert: "First\nSecond\nLast",
      },
      selection: { anchor: 0, head: 12 },
    });
  });
});
test("heading picker transforms selected lines and restores body", async ({
  page,
}) => {
  await page.locator("#heading-picker").click();
  await page.getByRole("menuitem", { name: "三级标题", exact: true }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("### First\n### Second\nLast");
  await page.locator("#heading-picker").click();
  await page.getByRole("menuitem", { name: "正文", exact: true }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("First\nSecond\nLast");
});
test("context actions use selected text and remain undoable", async ({
  page,
}) => {
  for (const [label, expected] of [
    ["加粗", "**First**"],
    ["斜体", "*First*"],
    ["行内代码", "`First`"],
    ["链接", "[First](https://)"],
    ["引用", "> First"],
    ["有序列表", "1. First"],
    ["无序列表", "- First"],
    ["任务列表", "- [ ] First"],
  ]) {
    await page.evaluate(() => {
      const q = (window as any).__quil;
      q.view.dispatch({ selection: { anchor: 0, head: 5 } });
    });
    await page
      .locator(".cm-content")
      .dispatchEvent("contextmenu", { clientX: 400, clientY: 300 });
    await page.getByRole("menuitem", { name: label, exact: true }).click();
    expect(
      await page.evaluate(() =>
        (window as any).__quil.view.state.doc.toString(),
      ),
    ).toBe(expected + "\nSecond\nLast");
    await page.evaluate(() => (window as any).__quil.undo());
  }
});
test("tutorial displays and downloads Markdown while preserving document", async ({
  page,
}) => {
  await page.locator("#help").click();
  await page.getByRole("button", { name: "教学文档", exact: true }).click();
  await expect(page.locator(".tutorial-dialog h1")).toHaveText("Quil 使用教学");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载 Markdown" }).click();
  expect((await download).suggestedFilename()).toBe("Quil使用教学.md");
  await page.getByRole("button", { name: "关闭教学" }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("First\nSecond\nLast");
});
