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

test("scroll anchor lookup benchmark with a fixed document and query trace", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { interpolate } = await import("/src/scroll-sync.ts");
    const samples = [];
    for (const count of [1200, 20000]) {
      const anchors = Array.from({ length: count }, (_, i) => ({
        line: i + 1,
        y: i * 19 + (i % 3),
      }));
      const times = [];
      let checksum = 0;
      for (let repeat = 0; repeat < 6; repeat++) {
        const start = performance.now();
        checksum = 0;
        for (let i = 0; i < 4000; i++) {
          const q = ((i * 7919) % count) + 1.25;
          checksum +=
            interpolate(anchors, q, "line", "y") +
            interpolate(anchors, q * 19, "y", "line");
        }
        if (repeat > 0) times.push(performance.now() - start);
      }
      samples.push({
        count,
        medianMs: times.sort((a, b) => a - b)[2],
        checksum,
      });
    }
    return samples;
  });
  console.log("SCROLL_LOOKUP", JSON.stringify(result));
  expect(result[0].checksum).toBeCloseTo(48103764.48529312, 4);
  expect(result[1].checksum).toBeCloseTo(799671778.0330808, 4);
});
