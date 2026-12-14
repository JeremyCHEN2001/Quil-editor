import { expect, test, type Page } from "@playwright/test";

test("editing a paragraph preserves the surrounding preview and outline nodes", async ({
  page,
}) => {
  await page.goto("/");
  const moved = await page.evaluateHandle(() => {
    const q = (window as any).__quil;
    const text = "# First\n\nMiddle\n\n## Last\n\nEnd";
    q.locationReloadDocument(text, "outline.md");
    q.setMode("split");
    const preview = document.querySelector("#preview")!;
    const outline = document.querySelector("#outline")!;
    const kept = new Set([...preview.children, ...outline.children]);
    kept.delete(preview.querySelector("p")!);
    const removed: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const { removedNodes } of records)
        for (const node of removedNodes)
          if (node instanceof Element && kept.has(node))
            removed.push(node.outerHTML);
    });
    observer.observe(preview, { childList: true });
    observer.observe(outline, { childList: true });
    q.view.dispatch({
      changes: { from: text.indexOf("Middle"), insert: "Changed " },
      selection: { anchor: text.length + 8 },
    });
    return () => {
      observer.disconnect();
      return removed;
    };
  });
  await expect(page.locator("#preview p").first()).toHaveText("Changed Middle");
  await expect(page.locator("#outline [aria-current]")).toHaveText("Last");
  expect(await moved.evaluate((read) => read())).toEqual([]);
  await page.locator("#outline button").last().click();
  await expect(page.locator("#position")).toHaveText("行 5，列 1");
});

async function appendAndReload(page: Page, suffix: string) {
  await page.locator(".cm-content").press("ControlOrMeta+End");
  await page.keyboard.insertText(suffix);
  await page.reload();
  await expect(page.locator(".cm-content")).toContainText(suffix);
}

test("one tab resumes its own draft; an inherited tab forks before writing", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("start"),
  });
  await expect(page.locator("#filename")).toHaveText("notes.txt");
  for (const suffix of ["-a", "-b", "-c"]) await appendAndReload(page, suffix);

  const opened = page.waitForEvent("popup");
  await page.evaluate(() => {
    window.open(location.href, "_blank");
  });
  const copy = await opened;
  await expect(copy.locator(".cm-content")).toHaveText("start-a-b-c");
  await copy.reload();
  await appendAndReload(copy, "-copy");
  await appendAndReload(page, "-original");
  await copy.reload();
  await expect(copy.locator(".cm-content")).toHaveText("start-a-b-c-copy");
  await expect(page.locator(".cm-content")).toHaveText("start-a-b-c-original");
  await page.locator(".save-info summary").click();
  await page.locator("#find-drafts").click();
  await expect(page.getByRole("option", { name: /notes\.txt/ })).toHaveCount(2);
});

test("paused HTML keeps the last preview across source mode, never a new document", async ({
  page,
}) => {
  await page.goto("/");
  const open = (text: string) =>
    page.locator("#file-input").setInputFiles({
      name: text + ".html",
      mimeType: "text/html",
      buffer: Buffer.from("<h1>" + text + "</h1>"),
    });
  await open("Before");
  const heading = page.frameLocator("#preview iframe").getByRole("heading");
  await expect(heading).toHaveText("Before");
  await page.locator("#preview-pause").click();
  const source = page.getByRole("radio", { name: "源码模式" });
  const split = page.getByRole("radio", { name: "分屏模式" });
  await source.click();
  await split.click();
  await expect(heading).toHaveText("Before");
  await expect(page.locator("#preview-label")).toHaveText("已暂停");
  await source.click();
  await page.locator(".cm-content").press("ControlOrMeta+a");
  await page.keyboard.insertText("<h1>After</h1>");
  await split.click();
  await expect(heading).toHaveText("Before");
  await expect(page.locator("#preview-label")).toContainText("有未预览修改");
  await page.locator("#preview-refresh").click();
  await expect(heading).toHaveText("After");
  await source.click();
  page.once("dialog", (d) => d.accept());
  await open("Other");
  await expect(heading).toHaveText("Other");
  await expect(page.locator("#preview-pause")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("unchanged desktop saves still check disk but do not reload the workspace", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.calls = [];
    w.quil = {
      readRecovery: async () => ({
        name: "notes.md",
        text: "# Entry",
        dirty: false,
        sessionId: "one",
      }),
      currentWorkspace: async () => ({ name: "Docs", entries: [] }),
      listDirectory: async () => {
        w.calls.push("list");
        return [];
      },
      onCommand: () => {},
      setNavigationVisible: async () => {},
      writeRecovery: async () => true,
      save: async (_text: string, as: boolean) => {
        w.calls.push(as ? "copy" : "save");
        return {
          name: as ? "copy.md" : "notes.md",
          unchanged: !as,
          format: { encoding: "UTF-8", bom: false, newline: "\n" },
        };
      },
    };
  });
  await page.goto("/");
  await expect(page.locator(".tree-root")).toHaveText("Docs");
  await page.evaluate(() => {
    (window as any).calls = [];
  });
  for (let i = 0; i < 3; i++) await page.locator("#save").click();
  await expect(page.locator("#file-status")).toHaveText("已保存");
  await page.keyboard.press("ControlOrMeta+Shift+s");
  await expect(page.locator("#filename")).toHaveText("copy.md");
  expect(await page.evaluate(() => (window as any).calls)).toEqual([
    "save",
    "save",
    "save",
    "copy",
    "list",
  ]);
});

test("saving edited HTML does not discard a paused snapshot when switching views", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).quil = {
      readRecovery: async () => ({
        name: "snapshot.html",
        text: "<h1>Before</h1>",
        dirty: false,
        sessionId: "html",
      }),
      currentWorkspace: async () => null,
      onCommand: () => {},
      setNavigationVisible: async () => {},
      writeRecovery: async () => true,
      save: async () => ({
        name: "snapshot.html",
        format: { encoding: "UTF-8", bom: false, newline: "\n" },
      }),
    };
  });
  await page.goto("/");
  const heading = page.frameLocator("#preview iframe").getByRole("heading");
  await expect(heading).toHaveText("Before");
  await page.locator("#preview-pause").click();
  await page.locator(".cm-content").press("ControlOrMeta+a");
  await page.keyboard.insertText("<h1>After</h1>");
  await page.locator("#save").click();
  await expect(page.locator("#file-status")).toHaveText("已保存");
  await page.getByRole("radio", { name: "源码模式" }).click();
  await page.getByRole("radio", { name: "分屏模式" }).click();
  await expect(heading).toHaveText("Before");
  await page.locator("#preview-refresh").click();
  await expect(heading).toHaveText("After");
});
