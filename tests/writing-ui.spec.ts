import { expect, test } from "@playwright/test";

test("narrow windows keep view names, editing commands and the sidebar accessible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto("/");
  await expect(page.locator("#compact-mode")).toHaveValue("focus");
  await page.getByLabel("当前视图").selectOption("split");
  await expect(page.locator("#preview-pane")).toBeVisible();
  await page.getByRole("button", { name: "更多设置" }).click();
  await expect(page.getByLabel("同步滚动")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "插入表格", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "切换侧栏" }).click();
  await expect(page.locator("#outline-panel")).toBeVisible();
  await page.getByRole("button", { name: "切换侧栏" }).click();
  await page.setViewportSize({ width: 1280, height: 860 });
  await expect(page.getByRole("radio", { name: "分屏模式" })).toBeChecked();
  await expect(page.locator("#md-tools")).toBeVisible();
});

test("workspace sidebar remembers the chosen panel and omits outline for JSON", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).quil = {
      readRecovery: async () => null,
      reset: async () => "one",
      writeRecovery: async () => true,
      onCommand: () => {},
      setNavigationVisible: async () => {},
      currentWorkspace: async () => ({ name: "Notes", entries: [] }),
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await page.reload();
  await expect(page.locator("#outline-panel")).toBeVisible();
  await expect(page.locator("#workspace-panel")).toBeHidden();
  await page.getByLabel("文档格式").selectOption("json");
  await expect(page.locator("#workspace-panel")).toBeVisible();
  await expect(page.locator("#outline-panel")).toBeHidden();
  await expect(page.locator("#md-tools")).toBeHidden();
  await expect(page.locator(".mode-group")).toBeHidden();
  await expect(page.locator(".tools #format-status")).toBeVisible();
  await page.getByLabel("文档格式").selectOption("markdown");
  await expect(page.locator("#outline-panel")).toBeVisible();
});

test("draft recovery, failed Save As, and retry have distinct file status", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.saveKinds = [];
    w.quil = {
      readRecovery: async () => ({
        name: "note.md",
        text: "draft",
        dirty: true,
        sessionId: "doc",
      }),
      currentWorkspace: async () => null,
      writeRecovery: async () => true,
      onCommand: () => {},
      setNavigationVisible: async () => {},
      save: async (_text: string, as: boolean) => {
        w.saveKinds.push(as);
        if (w.saveKinds.length === 1) throw Error("磁盘空间不足");
        return {
          name: "copy.md",
          format: { encoding: "UTF-8", newline: "\n", bom: false },
        };
      },
    };
  });
  await page.goto("/");
  await page.locator(".save-info summary").click();
  await expect(page.locator("#save-status")).toHaveText("草稿已保存在此设备");
  await expect(page.locator("#file-status")).toHaveText("未保存");
  await page.keyboard.press("ControlOrMeta+Shift+s");
  await expect(page.locator("#file-status")).toHaveText("保存失败");
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.locator("#filename")).toHaveText("copy.md");
  await expect(page.locator("#file-status")).toHaveText("已保存");
  expect(await page.evaluate(() => (window as any).saveKinds)).toEqual([
    true,
    true,
  ]);
});

for (const scale of [1.25, 1.5]) {
  test(`toolbar remains reachable at a 1280-pixel window with display scale ${scale}`, async ({
    browser,
    baseURL,
  }) => {
    const width = Math.floor(1280 / scale);
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height: 640 },
      deviceScaleFactor: scale,
    });
    try {
      await page.goto("/");
      await expect(page.locator("#save")).toBeVisible();
      const mode =
        width > 960
          ? page.getByRole("radio", { name: "即时编辑模式" })
          : page.getByLabel("当前视图");
      await expect(mode).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.getByRole("button", { name: "更多设置" }).click();
      await expect(
        page.getByRole("button", { name: "命令面板", exact: true }),
      ).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(page.locator("#more")).toBeFocused();
    } finally {
      await page.close();
    }
  });
}
