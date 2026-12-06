import fc from "fast-check";
import { expect, test, type Locator } from "@playwright/test";

async function textPoint(locator: Locator, offset: number) {
  return locator.evaluate((element, index) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, index);
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    // Aim just inside the next glyph so subpixel rounding cannot hit the previous run.
    return { x: rect.left + 1.5, y: rect.top + rect.height / 2 };
  }, offset);
}

test("focus mode keeps completed bold text styled in the active paragraph", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    (window as any).__quil.locationReloadDocument(
      "**你好**，正在编辑这里。\n下一行。\n\n**未闭合",
      "focus.md",
    );
    const { view } = (window as any).__quil;
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from } });
  });
  const bold = page.locator(".cm-content .focus-strong");
  await expect(bold).toHaveText("你好");
  await expect(bold).toHaveCSS("font-weight", "700");
  await expect(page.locator(".cm-content")).not.toContainText("**你好");
  await expect(page.locator(".live-block")).toContainText("**未闭合");
});

test("dragging rendered text creates a real source selection within and across blocks", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const source = "开头 **你好世界** 尾部。\n\n下一段内容。\n\n末尾";
  const reset = () =>
    page.evaluate((text) => {
      (window as any).__quil.locationReloadDocument(text, "focus.md");
    }, source);
  const grab = async (
    start: { x: number; y: number },
    end: { x: number; y: number },
  ) => {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await expect(page.locator(".live-block strong")).toBeVisible();
    await page.mouse.up();
  };
  const selection = () =>
    page.evaluate(() => {
      const state = (window as any).__quil.view.state;
      const { from, to, anchor, head } = state.selection.main;
      return { text: state.doc.sliceString(from, to), backward: anchor > head };
    });

  await reset();
  const bold = page.locator(".live-block strong");
  const first = await textPoint(bold, 0);
  const innerEnd = await textPoint(bold, 3);
  await grab(innerEnd, first);
  expect(await selection()).toEqual({ text: "你好世", backward: true });

  await reset();
  const next = page.locator(".live-block p").filter({ hasText: "下一段内容" });
  await grab(await textPoint(bold, 0), await textPoint(next, 3));
  expect(await selection()).toEqual({
    text: "你好世界** 尾部。\n\n下一段",
    backward: false,
  });
});

test("reference links resolve consistently and update when the definition changes", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument(
      "[规范][ref]\n\n[ref]: https://example.com\n\n在这里编辑",
      "ref.md",
    ),
  );
  const link = page.locator(".live-block a");
  await expect(link).toHaveAttribute("href", "https://example.com");
  await page.evaluate(() => {
    const { view } = (window as any).__quil;
    const url = view.state.doc.toString().indexOf("example.com");
    view.dispatch({
      changes: { from: url, to: url + 11, insert: "example.org" },
    });
  });
  await expect(link).toHaveAttribute("href", "https://example.org");
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await expect(page.locator("#preview a")).toHaveAttribute(
    "href",
    "https://example.org",
  );
});

test("rendered emphasis, reference targets and drag offsets agree with generated Markdown", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const words = fc
    .array(fc.constantFrom("中", "文", "a", "X", "界"), {
      minLength: 3,
      maxLength: 10,
    })
    .map((chars) => chars.join(""));
  await fc.assert(
    fc.asyncProperty(
      words,
      fc.nat(),
      fc.nat(),
      fc.boolean(),
      async (word, a, b, backward) => {
        const start = a % (word.length - 2),
          end = start + 1 + (b % (word.length - start - 1));
        const source =
          "开头 **" +
          word +
          "** [引用][ref]。\n\n[ref]: https://example.com/" +
          word.length +
          "\n\n末尾";
        await page.evaluate((text) => {
          const q = (window as any).__quil;
          q.locationReloadDocument(text, "property.md");
          q.setMode("focus");
          q.view.dispatch({ selection: { anchor: q.view.state.doc.length } });
        }, source);
        const link = page.locator(".live-block a");
        await expect(link).toHaveAttribute(
          "href",
          "https://example.com/" + word.length,
        );
        const bold = page.locator(".live-block strong");
        await expect(bold).toHaveText(word);
        const left = await textPoint(bold, start),
          right = await textPoint(bold, end);
        const [first, last] = backward ? [right, left] : [left, right];
        await page.mouse.move(first.x, first.y);
        await page.mouse.down();
        await page.mouse.move(last.x, last.y, { steps: 5 });
        await page.mouse.up();
        const selection = await page.evaluate(() => {
          const state = (window as any).__quil.view.state,
            { anchor, head, from, to } = state.selection.main;
          return {
            text: state.doc.sliceString(from, to),
            backward: anchor > head,
          };
        });
        expect(selection).toEqual({ text: word.slice(start, end), backward });
      },
    ),
    { numRuns: 18 },
  );
});
