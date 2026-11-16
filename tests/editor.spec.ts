import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => console.error("PAGE ERROR", error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
});
test("three modes share a buffer, selection, editor instance and undo history", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const q = (window as any).__quil,
      v = q.view,
      original = v.state.doc.toString();
    q.setMode("source");
    v.dispatch({
      changes: { from: 0, insert: "source edit\n" },
      selection: { anchor: 5 },
    });
    q.setMode("split");
    q.setMode("focus");
    const selection = v.state.selection.main.anchor;
    q.undo();
    const restored = v.state.doc.toString() === original;
    q.redo();
    return {
      same: q.view === v,
      selection,
      restored,
      redo: v.state.doc.toString().startsWith("source edit"),
    };
  });
  expect(result).toEqual({
    same: true,
    selection: 5,
    restored: true,
    redo: true,
  });
});
test("1000 mode switches preserve content and selection without editor recreation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const result = await page.evaluate(() => {
    const q = (window as any).__quil,
      v = q.view,
      text = v.state.doc.toString();
    v.dispatch({ selection: { anchor: 10, head: 20 } });
    for (let i = 0; i < 1000; i++)
      q.setMode(["focus", "split", "source"][i % 3]);
    return {
      same: q.view === v,
      text: v.state.doc.toString() === text,
      from: v.state.selection.main.from,
      to: v.state.selection.main.to,
    };
  });
  expect(result).toEqual({ same: true, text: true, from: 10, to: 20 });
  expect(errors).toEqual([]);
});
test("source mode creates no preview; split renders edits and focus renders inactive blocks", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "仅源码模式" }).click();
  await expect(page.locator("#preview")).toBeEmpty();
  await expect(page.locator(".live-block")).toHaveCount(0);
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({
      changes: {
        from: 0,
        to: v.state.doc.length,
        insert: "# Live heading\n\nParagraph **bold**",
      },
      selection: { anchor: 0 },
    });
  });
  await expect(page.locator("#preview")).toBeEmpty();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await expect(page.locator("#preview h1")).toHaveText("Live heading");
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({ changes: { from: 2, to: 14, insert: "Updated" } });
  });
  await expect(page.locator("#preview h1")).toHaveText("Updated");
  await page.getByRole("radio", { name: "专注模式" }).click();
  await expect(page.locator(".live-block strong")).toHaveText("bold");
});
test("settings and recovery persist, new document resets its history", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "仅源码模式" }).click();
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: "Recovery text" },
    });
  });
  await page.waitForTimeout(450);
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__quil);
  await expect(page.getByRole("radio", { name: "仅源码模式" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("Recovery text");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#new").click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("");
  expect(await page.evaluate(() => (window as any).__quil.undo())).toBe(false);
});
test("sanitizes untrusted markdown, preserves math and tables", async ({
  page,
}) => {
  const html = await page.evaluate(() =>
    (window as any).__quil.renderMarkdown(
      '<img src=x onerror="alert(1)"><script>alert(1)</script>\n\n$x^2$\n\n|a|b|\n|-|-|\n|1|2|',
    ),
  );
  expect(html).not.toContain("onerror");
  expect(html).not.toContain("<script");
  expect(html).toContain("katex");
  expect(html).toContain("<table>");
});
test("keyboard mode cycle, ratio clamp and no-document state", async ({
  page,
}) => {
  await page.keyboard.press("ControlOrMeta+Shift+p");
  await expect(page.getByRole("radio", { name: "分屏模式" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.locator("#divider").focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator("#divider")).toHaveAttribute("aria-valuenow", "80");
  await page.keyboard.press("Home");
  await expect(page.locator("#divider")).toHaveAttribute("aria-valuenow", "50");
  await page.locator("#more").click();
  await page.locator("#close").click();
  await expect(page.getByRole("radio", { name: "专注模式" })).toBeDisabled();
  await expect(page.locator("#empty")).toBeVisible();
});
test("renders mermaid asynchronously", async ({ page }) => {
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.view.dispatch({
      changes: {
        from: 0,
        to: q.view.state.doc.length,
        insert: "```mermaid\ngraph LR\n A-->B\n```",
      },
    });
    q.setMode("split");
  });
  await expect(page.locator("#preview svg")).toBeVisible({ timeout: 20000 });
});
test("captures focus, split and narrow layouts", async ({ page }) => {
  await page.waitForTimeout(150);
  await page.screenshot({ path: "test-results/quil-focus.png" });
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.screenshot({ path: "test-results/quil-split.png" });
  const lineOffset = await page.evaluate(() => {
    const marker = [
      ...document.querySelectorAll(".cm-lineNumbers .cm-gutterElement"),
    ].find((el) => el.textContent === "1");
    const line = document.querySelector(".cm-content .cm-line");
    return Math.abs(
      marker!.getBoundingClientRect().top - line!.getBoundingClientRect().top,
    );
  });
  expect(lineOffset).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 480, height: 800 });
  await page.screenshot({ path: "test-results/quil-narrow.png" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("100k-character document measures source input and split rendering", async ({
  page,
}) => {
  const metrics = await page.evaluate(async () => {
    const q = (window as any).__quil,
      v = q.view;
    q.setMode("source");
    const text =
      "## Heading\n\nA paragraph with **bold** and a [link](https://example.com).\n\n".repeat(
        1400,
      );
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: text },
      selection: { anchor: 20 },
    });
    await new Promise((r) => setTimeout(r, 100));
    const start = performance.now();
    v.dispatch({ changes: { from: 20, insert: "x" } });
    const input = performance.now() - start;
    const splitStart = performance.now();
    q.setMode("split");
    const split = performance.now() - splitStart;
    return {
      characters: text.length,
      sourceInputMs: input,
      splitSwitchMs: split,
    };
  });
  console.log("PERFORMANCE", JSON.stringify(metrics));
  expect(metrics.sourceInputMs).toBeLessThan(100);
  expect(metrics.characters).toBeGreaterThan(100000);
});
test("read-only locks edits and split search highlights preview text", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.locator("#search").click();
  await page
    .locator(".cm-search input[name=search]")
    .pressSequentially("Markdown");
  await expect(page.locator("#preview mark.search-hit").first()).toBeVisible();
  await page.locator("#more").click();
  await page.locator("#readonly").check();
  await expect(page.locator(".cm-content")).toHaveAttribute(
    "contenteditable",
    "false",
  );
});

test("navigation and sidebar collapse independently and pure mode restores both preferences", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.getByRole("button", { name: "更多设置" }).click();
  await page.getByRole("button", { name: "收起顶部导航" }).click();
  await expect(page.locator("#titlebar")).toBeHidden();
  await expect(page.locator("#toolbar")).toBeHidden();
  await expect(page.locator("#sidebar")).toBeVisible();

  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.locator("#sidebar")).toBeHidden();
  await page.getByRole("button", { name: "展开顶部导航" }).click();
  await expect(page.locator("#toolbar")).toBeVisible();
  await expect(page.locator("#sidebar")).toBeHidden();

  await page.getByRole("button", { name: "纯享模式", exact: true }).click();
  await expect(page.locator("#toolbar")).toBeHidden();
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page.locator("#preview-pane")).toBeVisible();
  await expect(page.locator("#workspace")).toHaveAttribute(
    "data-mode",
    "split",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#toolbar")).toBeVisible();
  await expect(page.locator("#sidebar")).toBeHidden();

  await page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expect(
    page.getByRole("button", { name: "退出纯享模式" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "退出纯享模式" }).click();
  await expect(page.locator("#toolbar")).toBeVisible();
});
