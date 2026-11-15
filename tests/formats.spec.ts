import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
});
test("TXT renders comfortable literal text and never interprets Markdown", async ({
  page,
}) => {
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument(
      "# plain\n**not bold**\nHello 文本",
      "note.txt",
    ),
  );
  await expect(page.locator("#workspace")).toHaveAttribute(
    "data-format",
    "text",
  );
  await expect(page.locator(".live-block")).toHaveCount(0);
  await expect(page.locator("#preview")).toBeEmpty();
  expect(
    await page
      .locator(".cm-content")
      .evaluate((el) => getComputedStyle(el).fontSize),
  ).toBe("17px");
  await expect(page.locator("#heading-picker")).toBeDisabled();
  await page.screenshot({ path: "test-results/quil-txt.png" });
});
test("JSON opens formatted preserving numeric tokens and duplicate keys", async ({
  page,
}) => {
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument(
      '{"big":12345678901234567890,"a":1e400,"a":-0,"text":"{ hi }"}',
      "data.json",
    ),
  );
  const doc = await page.evaluate(() =>
    (window as any).__quil.view.state.doc.toString(),
  );
  expect(doc).toContain('\n  "big": 12345678901234567890');
  expect(doc).toContain("1e400");
  expect(doc).toContain('"a": -0');
  await expect(page.locator(".cm-foldGutter")).toBeVisible();
  await expect(page.locator("#format-status")).toHaveText("JSON · 有效");
  await page.screenshot({ path: "test-results/quil-json.png" });
});
test("JSON paste autoformats, invalid JSON stays intact, undo is available", async ({
  page,
}) => {
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument("", "data.json"),
  );
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({
      changes: { from: 0, insert: '{"list":[1,2]}' },
      userEvent: "input.paste",
    });
  });
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
    )
    .toContain('\n  "list"');
  expect(await page.evaluate(() => (window as any).__quil.undo())).toBe(true);
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument("{bad json", "broken.json"),
  );
  await page.locator("#format-json").click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("{bad json");
  await expect(page.locator("#format-status")).toContainText("JSON · 语法有误");
});
test("format switch retains document and disables Markdown tools", async ({
  page,
}) => {
  const before = await page.evaluate(() =>
    (window as any).__quil.view.state.doc.toString(),
  );
  await page.locator("#file-kind").selectOption("text");
  await expect(page.locator("#workspace")).toHaveAttribute(
    "data-format",
    "text",
  );
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe(before);
  await page.locator("#file-kind").selectOption("markdown");
  await expect(page.locator("#heading-picker")).toBeEnabled();
});

test("deep JSON stays intact and JSON syntax diagnostics navigate to the error", async ({
  page,
}) => {
  const deeplyNested = "[".repeat(1500) + "0" + "]".repeat(1500);
  await page.evaluate(
    (text) => (window as any).__quil.locationReloadDocument(text, "deep.json"),
    deeplyNested,
  );
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe(deeplyNested);
  await page.locator("#format-json").click();
  await expect(page.locator("#toast")).toContainText("超过 256 层");
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument(
      '{\n  "foo": ?\n}',
      "bad.json",
    ),
  );
  await expect(page.locator("#format-status")).toContainText("2:10");
  await page.locator("#format-status").click();
  expect(
    await page.evaluate(
      () => (window as any).__quil.view.state.selection.main.head,
    ),
  ).toBe(11);
});
