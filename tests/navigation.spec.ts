import { test, expect } from "@playwright/test";

test("command palette is keyboard accessible, format aware and restores focus in pure mode", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByRole("combobox", { name: "命令面板" });
  await expect(input).toBeFocused();
  await input.fill("分屏");
  await expect(
    page.locator("#navigation-results").getByRole("option"),
  ).toHaveCount(1);
  await input.press("Enter");
  await expect(page.getByRole("radio", { name: "分屏模式" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.locator("#distraction-free").click();
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("没有这样的操作");
  await expect(
    page.locator("#navigation-results").getByRole("option"),
  ).toHaveCount(0);
  await expect(page.locator("#navigation-status")).toHaveText("没有匹配操作");
  await input.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.locator("#toolbar")).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#toolbar")).toBeVisible();
  await page.evaluate(() =>
    (window as any).__quil.locationReloadDocument('{"x":1}', "test.json"),
  );
  await page.keyboard.press("ControlOrMeta+k");
  await expect(
    page
      .locator("#navigation-results")
      .getByRole("option")
      .filter({ hasText: "格式化 JSON" }),
  ).toHaveCount(1);
  await expect(
    page
      .locator("#navigation-results")
      .getByRole("option")
      .filter({ hasText: "分屏模式" }),
  ).toHaveCount(0);
  await input.fill("教学");
  await expect(
    page.locator("#navigation-results").getByRole("option"),
  ).toHaveCount(1);
  await input.press("Enter");
  await expect(page.locator(".tutorial-dialog")).toBeVisible();
});

test("outline follows Markdown parsing, includes setext and ignores mixed fences", async ({
  page,
}) => {
  await page.goto("/");
  const source =
    "Title **bold**\n===\n\n````md\n# not a heading\n```\n## still code\n````\n\n  ## [Link](https://example.com) and `code`\n\nSubtitle\n---\n\n> ### Quoted\n\nEnd";
  await page.evaluate(
    (source) =>
      (window as any).__quil.locationReloadDocument(source, "outline.md"),
    source,
  );
  await expect(page.locator("#outline button")).toHaveText([
    "Title bold",
    "Link and code",
    "Subtitle",
    "Quoted",
  ]);
  await page.locator("#outline button").nth(2).click();
  await expect(page.locator("#outline [aria-current=location]")).toHaveText(
    "Subtitle",
  );
  expect(
    await page.evaluate(
      () => (window as any).__quil.view.state.selection.main.head,
    ),
  ).toBe(source.indexOf("Subtitle"));
  await page.getByRole("radio", { name: "仅源码模式" }).click();
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: "# Changed\n" },
    });
  });
  await expect(page.locator("#outline button")).toHaveText(["Changed"]);
});

test.describe("workspace navigation", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as any;
      const entries = [
        "draft.md",
        "nested/notes.txt",
        "data.json",
        "page.html",
      ].map((path) => ({
        path,
        name: path.split("/").pop(),
        directory: false,
      }));
      w.opened = [];
      w.choice = 2;
      w.quil = {
        readRecovery: async () => null,
        writeRecovery: async () => true,
        reset: async () => "start",
        setNavigationVisible: async () => {},
        onCommand: () => {},
        activate: async () => {},
        cancelWorkspaceScan: async () => {},
        confirmReplace: async () => w.choice,
        chooseWorkspace: async () => ({ name: "Chosen", entries }),
        save: async (text: string, _as: boolean, name: string) => {
          w.savedText = text;
          return {
            name,
            format: { encoding: "UTF-8", bom: false, newline: "\n" },
          };
        },
        currentWorkspace: async () => ({ name: "Notes", entries }),
        listDirectory: async () => entries,
        scanWorkspace: async ({ kind, query }: any) => {
          if (kind === "files")
            return { items: entries, scanned: 4, skipped: 0, limited: false };
          if (query === "slow") await new Promise((r) => setTimeout(r, 650));
          return {
            items: [
              {
                ...entries[2],
                line: 1,
                column: 7,
                offset: 19,
                before: '"b":"',
                after: '"}',
                version: "disk-version",
                uniqueContext: true,
                ordinal: 1,
                query: "needle",
                match: "needle",
                excerpt: query === "slow" ? "OLD" : "needle",
              },
            ],
            scanned: 4,
            skipped: 1,
            limited: true,
          };
        },
        openWorkspaceFile: async (path: string) => {
          w.opened.push(path);
          return {
            text:
              path === "data.json"
                ? w.changed || '{"a":"needle","b":"needle"}'
                : "# Content",
            name: path.split("/").pop(),
            sessionId: path,
            version: w.changed ? "new-version" : "disk-version",
            format: { encoding: "UTF-8", bom: false, newline: "\n" },
          };
        },
      };
    });
    await page.goto("/");
    await expect(page.locator(".cm-content")).toBeVisible();
  });

  test("desktop workspace tools, palette and save still use the bridge", async ({
    page,
  }) => {
    const tools = page.getByRole("group", { name: "工作区操作" });
    await expect(tools.getByRole("button", { name: "快速打开" })).toBeVisible();
    await expect(
      tools.getByRole("button", { name: "搜索工作区" }),
    ).toBeVisible();
    await tools.getByRole("button", { name: "打开文件夹" }).click();
    await expect(tools).toContainText("Chosen");
    await tools.getByRole("button", { name: "刷新文件树" }).click();
    await page.keyboard.press("ControlOrMeta+k");
    for (const label of ["快速打开", "搜索工作区", "打开文件夹"]) {
      await expect(
        page.getByRole("option", { name: new RegExp("^" + label) }),
      ).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^保存（/ }).click();
    await expect(page.locator("#toast")).toHaveText("文档已保存");
    expect(await page.evaluate(() => typeof (window as any).savedText)).toBe(
      "string",
    );
  });

  test("quick open filters nested paths, navigates via keyboard and protects unsaved content", async ({
    page,
  }) => {
    await page.keyboard.press("ControlOrMeta+p");
    const input = page.getByRole("combobox", { name: "快速打开" });
    await expect(
      page.locator("#navigation-results").getByRole("option"),
    ).toHaveCount(4);
    await input.fill("nested txt");
    await expect(
      page.locator("#navigation-results").getByRole("option"),
    ).toHaveCount(1);
    await input.press("Enter");
    await expect(page.locator("#filename")).toHaveText("notes.txt");
    await page.locator(".cm-content").press("End");
    await page.keyboard.insertText(" keep me");
    await page.keyboard.press("ControlOrMeta+p");
    await expect(
      page.locator("#navigation-results").getByRole("option"),
    ).toHaveCount(4);
    await input.press("ArrowDown");
    await expect(
      page.locator("#navigation-results").getByRole("option").nth(1),
    ).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(page.locator("#filename")).toHaveText("• notes.txt");
    expect(await page.evaluate(() => (window as any).opened)).toEqual([
      "nested/notes.txt",
    ]);
    await expect(page.locator(".cm-content")).toContainText("keep me");
  });

  for (const ambiguous of [false, true]) {
    test(
      "changed disk results require unique context: " + ambiguous,
      async ({ page }) => {
        await page.evaluate((duplicate) => {
          const value = '{"new":"needle","x":"needle","b":"needle"}';
          (window as any).changed = duplicate
            ? "[" + value + "," + value + "]"
            : value;
        }, ambiguous);
        await page.locator("#workspace-search").click();
        const input = page.getByRole("combobox", { name: "搜索工作区" });
        await input.fill("needle");
        await expect(
          page.locator("#navigation-results [role=option]"),
        ).toHaveCount(1);
        await input.press("Enter");
        await expect(page.locator("#filename")).toContainText("data.json");
        if (ambiguous)
          await expect(page.locator("#toast")).toContainText("无法唯一确认");
        const info = await page.evaluate(() => {
          const state = (window as any).__quil.view.state;
          return [
            state.selection.main.from,
            state.selection.main.to,
            state.doc.toString().lastIndexOf("needle"),
          ];
        });
        if (ambiguous) expect(info[0]).toBe(info[1]);
        else expect(info.slice(0, 2)).toEqual([info[2], info[2] + 6]);
      },
    );
  }
  test("workspace search rejects stale responses and locates a JSON match after formatting", async ({
    page,
  }) => {
    await page.keyboard.press("ControlOrMeta+Shift+f");
    const input = page.getByRole("combobox", { name: "搜索工作区" });
    await expect(page.locator("#navigation-status")).toContainText(
      "未保存修改",
    );
    await input.fill("slow");
    await page.waitForTimeout(230);
    await input.fill("needle");
    await expect(
      page.locator("#navigation-results").getByRole("option"),
    ).toContainText("needle");
    await page.waitForTimeout(700);
    await expect(
      page.locator("#navigation-results").getByRole("option"),
    ).not.toContainText("OLD");
    await expect(page.locator("#navigation-status")).toContainText(
      "结果可能不完整",
    );
    await expect(page.locator("#navigation-status")).toContainText("已跳过 1");
    await input.press("Enter");
    await expect(page.locator("#filename")).toContainText("data.json");
    const selected = await page.evaluate(() => {
      const v = (window as any).__quil.view;
      return {
        from: v.state.selection.main.from,
        text: v.state.sliceDoc(
          v.state.selection.main.from,
          v.state.selection.main.to,
        ),
        source: v.state.doc.toString(),
      };
    });
    expect(selected.text).toBe("needle");
    expect(selected.from).toBe(selected.source.lastIndexOf("needle"));
  });
});

test("startup IPC failure preserves recovery until an explicit retry succeeds", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).quil = {
      readRecovery: async () => {
        if (!sessionStorage.getItem("storageReady"))
          throw Error("temporary read failure");
        return {
          name: "recover.md",
          text: "protected",
          dirty: true,
          sessionId: "restored",
        };
      },
      reset: async () => {
        sessionStorage.setItem("cleared", "yes");
        throw Error("unexpected reset");
      },
      writeRecovery: async () => true,
      currentWorkspace: async () => null,
      onCommand: () => {},
      setNavigationVisible: async () => {},
    };
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "重试恢复" })).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("cleared")),
  ).toBeNull();
  await page.evaluate(() => sessionStorage.setItem("storageReady", "1"));
  await page.getByRole("button", { name: "重试恢复" }).click();
  await expect(page.locator("#filename")).toHaveText("• recover.md");
  await expect(page.locator(".cm-content")).toContainText("protected");
});

test("clicking an existing heading during the debounce follows the edited document", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const result = await page.evaluate(() => {
    const q = (window as any).__quil;
    q.locationReloadDocument("# First\n\n## Target\n\nEnd", "outline.md");
    const old = [
      ...document.querySelectorAll<HTMLButtonElement>("#outline button"),
    ].find((b) => b.textContent === "Target")!;
    q.view.dispatch({ changes: { from: 0, insert: "Preamble\n\n" } });
    old.click();
    return q.view.state.doc.lineAt(q.view.state.selection.main.head).text;
  });
  expect(result).toBe("## Target");
});
