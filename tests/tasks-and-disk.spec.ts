import { expect, test } from "@playwright/test";

test("tasks in active and rendered blocks support undo, drag and read-only", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const text =
    "# Plan\n\n- [ ] alpha\n  - [X] nested\n\n```md\n- [ ] example\n```\n\nEnd";
  await page.evaluate(
    (text) => (window as any).__quil.locationReloadDocument(text, "plan.md"),
    text,
  );
  const boxes = page.getByRole("checkbox", { name: "任务完成状态" });
  await expect(boxes).toHaveCount(2);
  const state = () =>
    page.evaluate(() => (window as any).__quil.view.state.doc.toString());
  await boxes.nth(1).click();
  expect(await state()).toBe(text.replace("[X]", "[ ]"));
  await page.evaluate(() => (window as any).__quil.undo());
  expect(await state()).toBe(text);
  await page.evaluate(() => {
    const v = (window as any).__quil.view;
    v.dispatch({ selection: { anchor: v.state.doc.line(3).to } });
  });
  const rect = (await boxes.first().boundingBox())!;
  await page.mouse.move(rect.x + 2, rect.y + 5);
  await page.mouse.down();
  await page.mouse.move(rect.x + 10, rect.y + 5, { steps: 4 });
  await page.mouse.up();
  expect(await state()).toBe(text);
  await boxes.first().focus();
  await page.keyboard.press("Space");
  expect(await state()).toBe(text.replace("[ ] alpha", "[x] alpha"));
  await page.getByRole("button", { name: "更多设置" }).click();
  await page.locator("#readonly").check();
  await expect(boxes.first()).toBeDisabled();
});

test("an edit during a disk check survives and can be compared", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.quil = {
      readRecovery: async () => ({
        sessionId: "1",
        name: "发布计划.txt",
        text: "版本计划\n周五交付",
        dirty: false,
      }),
      currentWorkspace: async () => null,
      onCommand: () => {},
      writeRecovery: async () => true,
      setNavigationVisible: async () => {},
      diskState: async () =>
        w.hold
          ? new Promise((resolve) => {
              w.finish = resolve;
            })
          : null,
      adoptDisk: async () => {
        throw Error("Unexpected adoption");
      },
    };
  });
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await page.evaluate(() => {
    const w = window as any;
    w.hold = true;
    window.dispatchEvent(new Event("focus"));
    w.__quil.view.dispatch({
      changes: { from: w.__quil.view.state.doc.length, insert: "（待确认）" },
    });
    w.finish({
      kind: "changed",
      text: "版本计划\n周四交付",
      hash: "h",
      format: { encoding: "UTF-8", bom: false, newline: "\n" },
    });
  });
  await page.getByRole("button", { name: "查看差异" }).click();
  await expect(page.getByRole("dialog")).toContainText("第 2 行");
  await expect(page.locator("#disk-diff pre").first()).toHaveText(
    "周五交付（待确认）",
  );
  await expect(page.locator("#disk-diff pre").last()).toHaveText("周四交付");
  await page.screenshot({ path: "test-results/quil-disk-diff.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator("#file-status")).toHaveText("未保存");
});
