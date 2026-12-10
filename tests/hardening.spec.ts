import { test, expect } from "@playwright/test";
test("incremental preview keeps unchanged blocks and maps clicks into text", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.view.dispatch({
      changes: {
        from: 0,
        to: q.view.state.doc.length,
        insert: "# Keep\n\nHello **precise** cursor.\n\nEdit me",
      },
      selection: { anchor: 0 },
    });
    q.setMode("split");
    (window as any).savedHeading = document.querySelector("#preview h1");
  });
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({ changes: { from: v.state.doc.length, insert: "!" } });
  });
  await page.waitForTimeout(150);
  expect(
    await page.evaluate(
      () =>
        (window as any).savedHeading === document.querySelector("#preview h1"),
    ),
  ).toBe(true);
  await page.getByRole("radio", { name: "即时编辑模式" }).click();
  await page.locator(".live-block strong").click();
  const pos = await page.evaluate(
    () => (window as any).__quil.view.state.selection.main.head,
  );
  expect(pos).toBeGreaterThan(14);
  expect(pos).toBeLessThan(25);
});
test("Chromium IME composition commits once and survives mode switches", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.setMode("source");
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: "" },
    });
    q.view.focus();
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "中文输入",
    selectionStart: 4,
    selectionEnd: 4,
  });
  await cdp.send("Input.insertText", { text: "中文输入" });
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.getByRole("radio", { name: "即时编辑模式" }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe("中文输入");
});
test("complex large document reports heap, input and preview retention", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const before = await cdp.send("Runtime.getHeapUsage");
  const metrics = await page.evaluate(async () => {
    const q = (window as any).__quil;
    const text = Array.from(
      { length: 1200 },
      (_, i) =>
        `## Section ${i}\n\n段落 **bold** [link](https://example.com) ${"长文内容".repeat(30)}\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n\`\`\`js\nconst value = ${i};\n\`\`\`\n\n`,
    ).join("");
    q.setMode("source");
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: text },
      selection: { anchor: 0 },
    });
    const start = performance.now();
    q.view.dispatch({ changes: { from: 5, insert: "X" } });
    const inputMs = performance.now() - start;
    q.setMode("split");
    await new Promise((r) => setTimeout(r, 300));
    q.setMode("source");
    return {
      characters: text.length,
      inputMs,
      previewChildren: document.querySelector("#preview")!.childElementCount,
    };
  });
  await cdp.send("HeapProfiler.collectGarbage");
  const after = await cdp.send("Runtime.getHeapUsage");
  console.log(
    "COMPLEX_METRICS",
    JSON.stringify({
      ...metrics,
      retainedHeapBytes: after.usedSize - before.usedSize,
    }),
  );
  expect(metrics.previewChildren).toBe(0);
  expect(metrics.inputMs).toBeLessThan(150);
});
test("HTML export visual matrix preserves headings tables math and diagrams", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.setMode("source");
    q.view.dispatch({
      changes: {
        from: 0,
        to: q.view.state.doc.length,
        insert:
          "# Export matrix\n\n中文 **bold** and $x^2$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```mermaid\ngraph LR\n A-->B\n```",
      },
    });
  });
  for (const mode of ["即时编辑模式", "分屏模式", "源码模式"]) {
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await page.locator("#more").click();
    const pending = page.waitForEvent("download");
    await page.locator("#export-html").click();
    const download = await pending;
    const stream = await download.createReadStream();
    let html = "";
    for await (const chunk of stream!) html += chunk.toString();
    const exported = await page.context().newPage();
    await exported.setContent(html);
    await expect(exported.locator("h1")).toHaveText("Export matrix");
    await expect(exported.locator("table")).toHaveCount(1);
    await expect(exported.locator("math")).toHaveCount(1);
    await expect(exported.locator("svg")).toHaveCount(1);
    await expect(exported.locator("svg")).toContainText("A");
    await expect(exported.locator("svg")).toContainText("B");
    await exported.screenshot({
      path: `test-results/export-${mode}.png`,
      fullPage: true,
    });
    await exported.close();
    await page.locator("#more").click();
  }
});
