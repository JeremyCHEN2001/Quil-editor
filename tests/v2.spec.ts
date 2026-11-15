import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
});
test("table editing adds rows and columns with a single undo across modes", async ({
  page,
}) => {
  const original = "| A | B |\n| --- | --- |\n| one | two |\n\nEnd";
  await page.evaluate((text) => {
    const q = (window as any).__quil;
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    });
    q.setMode("focus");
  }, original);
  await page.locator(".live-block table td").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: "test-results/quil-v2-table.png" });
  await page.getByLabel("第 2 行第 1 列").fill("changed");
  await page.getByRole("button", { name: "添加行", exact: true }).click();
  await page.getByLabel("第 3 行第 1 列").fill("new row");
  await page.getByRole("button", { name: "添加列", exact: true }).click();
  await page.getByLabel("第 2 列对齐").selectOption("center");
  await page.getByRole("button", { name: "应用", exact: true }).click();
  let text = await page.evaluate(() =>
    (window as any).__quil.view.state.doc.toString(),
  );
  expect(text).toContain("changed");
  expect(text).toContain("new row");
  expect(text).toContain(":---:");
  await page.getByRole("radio", { name: "仅源码模式" }).click();
  await page.evaluate(() => (window as any).__quil.undo());
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe(original);
});
test("image inspector edits alt and width without changing neighboring prose", async ({
  page,
}) => {
  const source = "Before ![old](https://example.com/picture.png) after\n\nEnd";
  await page.evaluate((text) => {
    const q = (window as any).__quil;
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    });
    q.setMode("focus");
  }, source);
  await page.locator(".live-block img").click();
  await page.getByLabel("替代文字").fill("new alt");
  await page.getByLabel("宽度（像素，留空为原始尺寸）").fill("320");
  await page.getByRole("button", { name: "应用", exact: true }).click();
  const text = await page.evaluate(() =>
    (window as any).__quil.view.state.doc.toString(),
  );
  expect(text).toBe(
    'Before <img src="https://example.com/picture.png" alt="new alt" width="320"> after\n\nEnd',
  );
  await page.evaluate(() => (window as any).__quil.undo());
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toBe(source);
});
test("new table and image controls work, and readonly blocks object changes", async ({
  page,
}) => {
  await page.getByRole("button", { name: "插入表格", exact: true }).click();
  await page.getByRole("button", { name: "应用", exact: true }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toContain("| 列 1 | 列 2 |");
  await page.getByRole("button", { name: "插入图片", exact: true }).click();
  await page.getByLabel("图片路径或 HTTPS 地址").fill("assets/photo.png");
  await page.getByLabel("替代文字").fill("Picture");
  await page.getByRole("button", { name: "应用", exact: true }).click();
  expect(
    await page.evaluate(() => (window as any).__quil.view.state.doc.toString()),
  ).toContain("![Picture](<assets/photo.png>)");
  await page.locator("#more").click();
  await page.locator("#readonly").check();
  await page.locator("#more").click();
  await page.getByRole("button", { name: "插入表格", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("mapped scroll stays within one source line across variable block heights", async ({
  page,
}) => {
  await page.evaluate(() => {
    const q = (window as any).__quil;
    const source = Array.from(
      { length: 50 },
      (_, i) =>
        `## Section ${i}\n\n${i % 3 === 0 ? "| A | B |\n| --- | --- |\n| one | two |\n| three | four |" : i % 3 === 1 ? "```javascript\n" + "longCode ".repeat(90) + "\nshort()\n```" : "Paragraph words. ".repeat(35)}\n\n`,
    ).join("");
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: source },
      selection: { anchor: 0 },
    });
    q.setMode("split");
  });
  await page.waitForTimeout(250);
  for (const line of [25, 75, 125]) {
    await page.evaluate((line) => {
      const q = (window as any).__quil;
      q.view.scrollDOM.scrollTop = q.view.lineBlockAt(
        q.view.state.doc.line(line).from,
      ).top;
    }, line);
    await page.waitForTimeout(150);
    const drift = await page.evaluate(() => {
      const s = (window as any).__quil.scrollSync;
      return Math.abs(s.sourceLine() - s.previewLine());
    });
    expect(drift).toBeLessThanOrEqual(1);
  }
  await page.evaluate(() => {
    document.querySelector("#preview")!.scrollTop = 1500;
  });
  await page.waitForTimeout(150);
  expect(
    await page.evaluate(() => {
      const s = (window as any).__quil.scrollSync;
      return Math.abs(s.sourceLine() - s.previewLine());
    }),
  ).toBeLessThanOrEqual(1);
});
test("mode roundtrips preserve scroll inside multi-line tables", async ({
  page,
}) => {
  await page.evaluate(() => {
    const q = (window as any).__quil;
    const doc = Array.from(
      { length: 25 },
      (_, i) =>
        `## Heading ${i}\n\n| A | B |\n|---|---|\n| a | b |\n| c | d |\n| e | f |\n\n`,
    ).join("");
    q.view.dispatch({
      changes: { from: 0, to: q.view.state.doc.length, insert: doc },
      selection: { anchor: 0 },
    });
    q.setMode("source");
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.view.scrollDOM.scrollTop = q.view.lineBlockAt(
      q.view.state.doc.line(53).from,
    ).top;
  });
  await page.waitForTimeout(100);
  const initial = await page.evaluate(() =>
    (window as any).__quil.scrollSync.sourceLine(),
  );
  for (let i = 0; i < 6; i++) {
    await page.getByRole("radio", { name: "专注模式" }).click();
    await page.waitForTimeout(70);
    await page.getByRole("radio", { name: "分屏模式" }).click();
    await page.waitForTimeout(70);
    await page.getByRole("radio", { name: "仅源码模式" }).click();
    await page.waitForTimeout(70);
  }
  const final = await page.evaluate(() =>
    (window as any).__quil.scrollSync.sourceLine(),
  );
  // Native font metrics can shift a fractional source line after several mode changes.
  expect(Math.abs(initial - final)).toBeLessThanOrEqual(1.25);
});

test("remote images require document consent and missing images warn before HTML export", async ({
  page,
}) => {
  let fetched = 0;
  await page.route("https://quil-audit.invalid/**", async (route) => {
    fetched++;
    await route.abort();
  });
  await page.evaluate(() => {
    const q = (window as any).__quil;
    q.locationReloadDocument(
      '# Images\n\n![remote](https://quil-audit.invalid/pixel.png)\n\n![missing](missing.png)\n\n<img src=" https://quil-audit.invalid/raw.png " alt="raw">',
      "pictures.md",
    );
    q.setMode("split");
  });
  await expect(page.locator("#preview img").first()).toHaveAttribute(
    "data-remote-src",
    /quil-audit/,
  );
  await expect(page.locator("#preview img[alt=raw]")).toHaveAttribute(
    "data-remote-src",
    "https://quil-audit.invalid/raw.png",
  );
  expect(fetched).toBe(0);
  await page.locator("#more").click();
  await page.locator("#remote-images").check();
  await expect.poll(() => fetched).toBeGreaterThan(0);
  let warning = "";
  page.once("dialog", async (dialog) => {
    warning = dialog.message();
    await dialog.dismiss();
  });
  await page.locator("#export-html").click();
  await expect.poll(() => warning).toContain("missing.png");
});
