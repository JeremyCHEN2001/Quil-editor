import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function openFile(page: Page, name: string, buffer: Buffer) {
  await page.locator("#file-input").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer,
  });
  await expect(page.locator("#filename")).toHaveText(name);
}

test("independent web tabs can recover both documents after closing", async ({
  context,
  page,
}) => {
  const second = await context.newPage();
  for (const [tab, name, text] of [
    [page, "first.txt", "First document"],
    [second, "second.txt", "Second document"],
  ] as const) {
    await tab.goto("/");
    await openFile(tab, name, Buffer.from(text));
    await tab.locator(".cm-content").press("End");
    await tab.keyboard.insertText(" edited");
    await expect(tab.locator("#file-status")).toHaveText("未保存");
    await expect(tab.locator("#save-status")).toHaveText("草稿已保存在此设备", {
      useInnerText: false,
    });
  }
  await second.reload();
  await expect(second.locator(".cm-content")).toContainText(
    "Second document edited",
  );
  await page.reload();
  await expect(page.locator(".cm-content")).toContainText(
    "First document edited",
  );

  await page.close();
  await second.close();
  const reopened = await context.newPage();
  await reopened.goto("/");
  await reopened.getByText("恢复记录", { exact: true }).click();
  await expect(
    reopened.getByRole("button", { name: "找回草稿", exact: true }),
  ).toBeVisible();
  await reopened.getByRole("button", { name: "找回草稿", exact: true }).click();
  const list = reopened.getByRole("listbox");
  await expect(list.getByRole("option")).toHaveCount(2);
  for (const [name, text] of [
    ["first.txt", "First document edited"],
    ["second.txt", "Second document edited"],
  ]) {
    await list.getByRole("option", { name: new RegExp(name) }).click();
    await expect(reopened.locator(".cm-content")).toContainText(text);
    if (name === "first.txt") {
      if (
        !(await reopened
          .getByRole("button", { name: "找回草稿", exact: true })
          .isVisible())
      )
        await reopened.getByText("恢复记录", { exact: true }).click();
      await reopened
        .getByRole("button", { name: "找回草稿", exact: true })
        .click();
    }
  }
});

test("web download preserves the bytes of an unchanged UTF-8 BOM CRLF document", async ({
  page,
}) => {
  const original = Buffer.from("\uFEFF第一行\r\n第二行\r\n");
  await page.goto("/");
  await openFile(page, "original.txt", original);
  const pending = page.waitForEvent("download");
  await page.locator("#save").click();
  expect(await readFile((await (await pending).path())!)).toEqual(original);
  await expect(page.getByRole("button", { name: /下载副本/ })).toBeVisible();
});

test("disk comparisons navigate between far-apart change hunks", async ({
  page,
}) => {
  const lines = Array.from({ length: 250 }, (_, index) => `line ${index + 1}`);
  const local = [...lines],
    disk = [...lines];
  local[2] = "local line 3";
  disk[219] = "disk line 220";
  await page.addInitScript(
    ({ local, disk }) => {
      (window as any).quil = {
        readRecovery: async () => ({
          name: "long.txt",
          text: local,
          dirty: true,
          sessionId: "one",
        }),
        currentWorkspace: async () => null,
        onCommand: () => {},
        setNavigationVisible: async () => {},
        writeRecovery: async () => true,
        diskState: async () => ({
          kind: "changed",
          hash: "next",
          text: disk,
          format: { encoding: "UTF-8", bom: false, newline: "\n" },
        }),
      };
    },
    { local: local.join("\n"), disk: disk.join("\n") },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "查看差异" }).click();
  const dialog = page.locator("#disk-diff");
  await expect(dialog.locator("pre").first()).toContainText("local line 3");
  await dialog.getByLabel("跳到差异").selectOption({ index: 1 });
  await expect(dialog.locator("pre").last()).toContainText("disk line 220");
  await expect(dialog).toContainText("第 220 行");
  await dialog.getByRole("button", { name: "上一处差异" }).click();
  await expect(dialog.locator("pre").first()).toContainText("local line 3");
});

for (const platform of ["MacIntel", "Win32", "Linux x86_64"]) {
  test(`web leaves printing and workspace shortcuts to the browser (${platform})`, async ({
    page,
  }) => {
    await page.addInitScript((platform) => {
      Object.defineProperty(navigator, "platform", { value: platform });
    }, platform);
    await page.goto("/");
    const editor = page.locator(".cm-content");
    await expect(editor).toBeVisible();
    await editor.focus();
    const allowed = await editor.evaluate((element) =>
      [
        { key: "p", ctrlKey: true },
        { key: "p", metaKey: true },
        { key: "f", shiftKey: true, ctrlKey: true },
        { key: "F", shiftKey: true, ctrlKey: true },
        { key: "f", shiftKey: true, metaKey: true },
      ].map((options) =>
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            ...options,
            bubbles: true,
            cancelable: true,
          }),
        ),
      ),
    );
    expect(allowed).toEqual([true, true, true, true, true]);
    const modifier = platform === "MacIntel" ? "Meta" : "Control";
    const search = page.locator(".cm-search input[name=search]");
    await editor.press(`${modifier}+Shift+f`);
    await expect(search).toHaveCount(0);
    await editor.press(`${modifier}+f`);
    await expect(search).toBeFocused();
    await search.press("Escape");
    await expect(search).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator("#print-content")).toContainText("给思考");
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator("#print-content")).toHaveCount(0);
    await page.keyboard.press(`${modifier}+k`);
    const results = page.getByRole("listbox");
    await expect(
      results.getByRole("option", { name: /查找与替换/ }),
    ).toBeVisible();
    await expect(
      results.getByRole("option", { name: /打开文件夹|搜索工作区|快速打开/ }),
    ).toHaveCount(0);
  });
}

test("web copies recover encoding metadata and ask before normalizing mixed newlines", async ({
  page,
}) => {
  await page.goto("/");
  const text = "\uFEFF第一行\r\n第二行\n第三行\r\n";
  const original = Buffer.from(text, "utf16le").swap16();
  await openFile(page, "mixed.txt", original);
  await page.reload();
  await expect(page.locator("#filename")).toHaveText("mixed.txt");
  await expect(page.locator("#encoding-status")).toHaveText(
    "UTF-16BE · 混合换行",
  );
  let pending = page.waitForEvent("download");
  await page.locator("#save").click();
  expect(await readFile((await (await pending).path())!)).toEqual(original);

  await page.locator(".cm-content").press("ControlOrMeta+End");
  await page.keyboard.insertText("末行");
  const confirmation = page.waitForEvent("dialog");
  const cancelClick = page.locator("#save").click();
  const dialog = await confirmation;
  expect(dialog.message()).toContain("统一使用 CRLF 换行");
  await dialog.dismiss();
  await cancelClick;
  await expect(page.locator("#file-status")).toHaveText("未保存");
  const nextConfirmation = page.waitForEvent("dialog");
  pending = page.waitForEvent("download");
  const acceptClick = page.locator("#save").click();
  await (await nextConfirmation).accept();
  await acceptClick;
  const bytes = await readFile((await (await pending).path())!);
  expect(bytes).toEqual(
    Buffer.from(
      text.replace("第二行\n", "第二行\r\n") + "末行",
      "utf16le",
    ).swap16(),
  );
});

test("large replacement remains fully inspectable when precise alignment reaches its budget", async ({
  page,
}) => {
  const local = Array.from(
    { length: 2050 },
    (_, index) => `local-${index + 1}`,
  ).join("\n");
  const disk = Array.from(
    { length: 2050 },
    (_, index) => `disk-${index + 1}`,
  ).join("\n");
  await page.addInitScript(
    ({ local, disk }) => {
      (window as any).quil = {
        readRecovery: async () => ({
          name: "full-change.txt",
          text: local,
          dirty: true,
          sessionId: "one",
        }),
        currentWorkspace: async () => null,
        onCommand: () => {},
        setNavigationVisible: async () => {},
        writeRecovery: async () => true,
        diskState: async () => ({
          kind: "changed",
          hash: "next",
          text: disk,
          format: { encoding: "UTF-8", bom: false, newline: "\n" },
        }),
      };
    },
    { local, disk },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "查看差异" }).click();
  await expect(page.locator("#disk-diff pre").last()).toContainText("disk-1");
  const chunk = page.getByRole("spinbutton", { name: "片段" });
  await expect(chunk).toHaveAttribute("max", "13");
  await chunk.fill("13");
  await chunk.press("Tab");
  await expect(page.locator("#disk-diff pre").last()).toContainText(
    "disk-2050",
  );
});
