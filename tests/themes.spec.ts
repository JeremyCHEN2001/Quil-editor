import { expect, test, type Page } from "@playwright/test";

async function chooseTheme(page: Page, name: string) {
  const picker = page.getByRole("group", { name: "主题", exact: true });
  if (!(await picker.isVisible())) await page.locator("#more").click();
  await picker.getByText(name, { exact: true }).click();
  await expect(picker.getByRole("radio", { name, exact: true })).toBeChecked();
}

test("switching themes preserves the live editor, selection, viewport and undo history", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await page.evaluate(() => {
    const { view } = (window as any).__quil;
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: Array.from(
          { length: 80 },
          (_, i) => `## 第 ${i + 1} 节\n\n段落与 **加粗** 文字。\n\n`,
        ).join(""),
      },
    });
  });
  await expect(page.locator("#preview h2")).toHaveCount(80);
  await page.evaluate(() => {
    const { view } = (window as any).__quil;
    const line = view.state.doc.line(Math.floor(view.state.doc.lines / 2));
    view.dispatch({
      changes: { from: line.from, insert: "中文" },
      selection: { anchor: line.from, head: line.from + 2 },
      scrollIntoView: true,
    });
  });
  await expect
    .poll(() => page.locator(".cm-scroller").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  const state = await page.evaluate(() => {
    const w = window as any;
    const view = w.__quil.view;
    w.__quilThemeSnapshot = { view, doc: view.state.doc };
    return {
      selection: view.state.selection.toJSON(),
      scroll: view.scrollDOM.scrollTop,
    };
  });
  expect(state.scroll).toBeGreaterThan(0);
  for (const [theme, label, paper] of [
    ["night", "黑夜", "rgb(25, 29, 27)"],
    ["forest", "丛林", "rgb(40, 56, 42)"],
    ["glass", "玻璃", "rgb(248, 251, 255)"],
    ["light", "浅色", "rgb(253, 254, 251)"],
    ["forest", "丛林", "rgb(40, 56, 42)"],
  ]) {
    await chooseTheme(page, label);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator("#workspace")).toHaveCSS(
      "background-color",
      paper,
    );
    const current = await page.evaluate(() => {
      const w = window as any;
      const view = w.__quil.view;
      return {
        same:
          view === w.__quilThemeSnapshot.view &&
          view.state.doc === w.__quilThemeSnapshot.doc,
        selection: view.state.selection.toJSON(),
        scroll: view.scrollDOM.scrollTop,
      };
    });
    expect(current).toEqual({ same: true, ...state });
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#more")).toBeFocused();
  await page.evaluate(() => (window as any).__quil.undo());
  expect(await page.locator(".cm-content").textContent()).not.toContain("中文");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "forest");
  await page.locator("#more").click();
  await expect(page.getByRole("radio", { name: "丛林" })).toBeChecked();
});

test("theme colors reach syntax and support keyboard selection in a narrow window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({
    name: "sample.json",
    mimeType: "application/json",
    buffer: Buffer.from('{\n  "title": "写作",\n  "ready": true\n}'),
  });
  await expect(page.locator("#workspace")).toHaveAttribute(
    "data-format",
    "json",
  );
  const value = page
    .locator(".cm-content span")
    .getByText('"写作"', { exact: true });
  await expect(value).toHaveCSS("color", "rgb(170, 17, 17)");
  await chooseTheme(page, "黑夜");
  await expect(value).toHaveCSS("color", "rgb(237, 188, 167)");
  await page.getByRole("radio", { name: "黑夜" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "丛林" })).toBeChecked();
  await expect(value).toHaveCSS("color", "rgb(241, 199, 145)");
  await page.keyboard.press("Escape");
  await expect(page.locator("#more")).toBeFocused();
});

test("HTML keeps its authored colors and print and HTML export use light paper", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await chooseTheme(page, "黑夜");
  await page.keyboard.press("Escape");
  await page.locator("#file-input").setInputFiles({
    name: "colors.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      "<style>body{background:#ffe5bf;color:#30291e}@media(prefers-color-scheme:dark){body{background:#222}}</style><h1>作者页面</h1>",
    ),
  });
  await expect(page.frameLocator("#preview iframe").locator("body")).toHaveCSS(
    "background-color",
    "rgb(255, 229, 191)",
  );
  await chooseTheme(page, "丛林");
  await page.keyboard.press("Escape");
  await expect(page.frameLocator("#preview iframe").locator("body")).toHaveCSS(
    "background-color",
    "rgb(255, 229, 191)",
  );

  await chooseTheme(page, "玻璃");
  await page.keyboard.press("Escape");
  await page.locator("#file-input").setInputFiles({
    name: "print.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# 浅色输出\n\n> 引用\n\n`行内代码`\n"),
  });
  await expect(page.locator("#filename")).toHaveText("print.md");
  await page.locator("#more").click();
  const download = page.waitForEvent("download");
  await page.locator("#export-html").click();
  const stream = await (await download).createReadStream();
  let html = "";
  for await (const chunk of stream!) html += chunk.toString();
  const exported = await context.newPage();
  try {
    await exported.setContent(html);
    await expect(exported.locator("html")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(exported.locator("h1")).toHaveText("浅色输出");
  } finally {
    await exported.close();
  }

  await page.evaluate(() => {
    window.print = () => {
      const article = document.querySelector("#print-content")!.cloneNode(true);
      setTimeout(() => document.body.append(article), 0);
    };
  });
  await page.locator("#print").click();
  await expect(page.locator("#print-content h1")).toHaveText("浅色输出", {
    useInnerText: false,
  });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator("#print-content h1")).toHaveCSS(
    "color",
    "rgb(48, 62, 43)",
  );
  await expect(page.locator("#print-content blockquote")).toHaveCSS(
    "background-color",
    "rgb(245, 247, 241)",
  );
});

test("forest artwork stays outside the writing column and out of split panes", async ({
  page,
}) => {
  await page.goto("/");
  await chooseTheme(page, "丛林");
  await page.keyboard.press("Escape");

  const landscape = async () =>
    page.locator("#workspace").evaluate((workspace) => {
      const artwork = getComputedStyle(workspace, "::before");
      const edge = workspace.getBoundingClientRect().right;
      const editor = workspace.querySelector(".cm-content")!;
      return {
        width: parseFloat(artwork.width),
        pointerEvents: artwork.pointerEvents,
        image: artwork.backgroundImage,
        overlapsColumn:
          edge - parseFloat(artwork.width) <
          editor.getBoundingClientRect().right - 1,
        background: getComputedStyle(workspace).backgroundImage,
      };
    });

  const wide = await landscape();
  expect(wide.width).toBeGreaterThan(0);
  expect(wide.image).toContain("forest-vignette");
  expect(wide.background).toContain("linear-gradient");
  expect(wide.overlapsColumn).toBe(false);
  expect(wide.pointerEvents).toBe("none");

  await page.getByRole("radio", { name: "分屏模式" }).click();
  expect((await landscape()).image).toBe("none");
  await page.getByRole("radio", { name: "即时编辑模式" }).click();
  await page.setViewportSize({ width: 480, height: 800 });
  await expect(page.getByLabel("当前视图")).toHaveValue("focus");
  expect((await landscape()).width).toBe(0);
  await expect(page.locator("#workspace")).toBeInViewport();

  await chooseTheme(page, "黑夜");
  expect((await landscape()).image).toBe("none");
});

test("glass refracts the backdrop and honors reduced motion", async ({
  page,
}) => {
  await page.goto("/");
  await chooseTheme(page, "玻璃");
  const root = page.locator("html"),
    menu = page.locator("#menu");
  await expect(root).toHaveAttribute("data-theme", "glass");
  // Place visible edges behind the menu so the measurement distinguishes
  // optical displacement from tint, blur, or specular lighting.
  await page.locator("#workspace").evaluate((workspace) => {
    workspace.style.backgroundImage =
      "repeating-linear-gradient(38deg,#f9fbfe 0 22px,#84a9d9 22px 44px)";
  });
  const toolbar = page.locator("#toolbar");
  const toolbarRect = (await toolbar.boundingBox())!;
  await page.mouse.move(toolbarRect.x + 540, toolbarRect.y + 26);
  const highlight = () =>
    toolbar.evaluate((el) => el.style.getPropertyValue("--glass-light-x"));
  await expect.poll(highlight).toBe("540px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(toolbarRect.x + 600, toolbarRect.y + 35);
  await expect(menu).toHaveCSS("animation-name", "none");
  await expect.poll(highlight).toBe("");
  await page.mouse.move(730, 310);
  const displacement = page.locator("#quil-glass-refraction feDisplacementMap");
  const supported = await root.evaluate((el) =>
    el.classList.contains("has-glass-refraction"),
  );
  if (supported) {
    await expect(menu).toHaveCSS(
      "backdrop-filter",
      /quil-glass-refraction.*blur/,
    );
    const bent = await menu.screenshot({ animations: "disabled" });
    await displacement.evaluate((element) =>
      element.setAttribute("scale", "0"),
    );
    const flat = await menu.screenshot({ animations: "disabled" });
    expect(bent.equals(flat)).toBe(false);
  } else {
    await expect(menu).toHaveCSS("backdrop-filter", /blur/);
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#more")).toBeFocused();
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "glass");
});
