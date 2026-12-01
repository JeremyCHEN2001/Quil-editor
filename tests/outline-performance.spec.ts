import { test, expect } from "@playwright/test";
test("1200-heading navigation measures input to frame and delayed outline work", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  const metrics = await page.evaluate(async () => {
    const { view, setMode } = (window as any).__quil;
    setMode("source");
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: Array.from(
          { length: 1200 },
          (_, i) => "## Section " + i + "\n\n" + "中文段落 ".repeat(30) + "\n",
        ).join("\n"),
      },
    });
    const pause = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));
    await pause(500);
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) =>
      tasks.push(...list.getEntries().map((e) => e.duration)),
    );
    observer.observe({ entryTypes: ["longtask"] });
    const samples: number[][] = [[], []];
    for (const i of [0, 1]) {
      for (let n = 0; n < 35; n++) {
        const pos = view.state.doc.line(n * 4 + 1).from;
        const start = performance.now();
        view.dispatch(
          i === 0
            ? { selection: { anchor: pos } }
            : {
                changes: { from: pos, insert: "A" },
                selection: { anchor: pos + 1 },
              },
        );
        await new Promise(requestAnimationFrame);
        samples[i].push(performance.now() - start);
      }
    }
    await pause(550);
    observer.disconnect();
    const p95 = samples.map(
      (a) => a.sort((x, y) => x - y)[Math.ceil(a.length * 0.95) - 1],
    );
    return {
      navigationP95: p95[0],
      inputP95: p95[1],
      longestTask: Math.max(0, ...tasks),
      headings: document.querySelectorAll("#outline button").length,
    };
  });
  console.log("OUTLINE_PERF", JSON.stringify(metrics));
  expect(metrics.headings).toBeGreaterThan(1100);
});
