import { expect, test } from "@playwright/test";
import fc from "fast-check";
import { interpolate, scrollAnchors } from "../src/scroll-sync";
import { prettyJson } from "../src/formats";
import { locateHit } from "../src/search-position";
import { confirmReplacement } from "../src/document-session";

test("scroll coordinates stay ordered and both lookups match a linear oracle", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.tuple(
          fc.integer({ min: -2, max: 40 }),
          fc.integer({ min: -30, max: 200 }),
        ),
        { maxLength: 80 },
      ),
      fc.integer({ min: 1, max: 40 }),
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: -100, max: 800 }),
      (entries, lines, end, quarter) => {
        const points = scrollAnchors(new Map(entries), lines, end);
        expect(points[0].line).toBe(1);
        expect(points.at(-1)).toEqual({ line: lines + 1, y: end });
        for (let i = 1; i < points.length; i++) {
          expect(points[i].line).toBeGreaterThan(points[i - 1].line);
          expect(points[i].y).toBeGreaterThanOrEqual(points[i - 1].y);
        }
        const q = quarter / 4;
        for (const [from, to] of [
          ["line", "y"],
          ["y", "line"],
        ] as const) {
          const i = points.findIndex((p) => p[from] >= q);
          let expected = points.at(-1)![to];
          if (i === 0) expected = points[0][to];
          if (i > 0) {
            const a = points[i - 1],
              b = points[i];
            expected =
              a[to] + ((q - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
          }
          expect(interpolate(points, q, from, to)).toBeCloseTo(expected, 10);
        }
      },
    ),
    {
      numRuns: 400,
      examples: [
        [
          [
            [1, 0],
            [2, 30],
            [3, 10],
            [4, 20],
          ],
          4,
          50,
          85,
        ],
      ],
    },
  );
});

test("JSON layout preserves original tokens and maps repeated hits to their own occurrence", () => {
  const token = fc.oneof(
    fc.string().map((value) => JSON.stringify(value)),
    fc.constantFrom(
      "900719925474099312345",
      "-0",
      "1.30e+009",
      '"中文  😀"',
      '"a\\u0062"',
    ),
  );
  fc.assert(
    fc.property(
      fc.array(token, { minLength: 1, maxLength: 12 }),
      fc.nat(),
      (tokens, n) => {
        const pair = (t: string) => '"needle":' + t;
        const raw = "{" + tokens.map(pair).join(",") + "}";
        const formatted = prettyJson(raw);
        expect(formatted).toBe(
          "{\n" + tokens.map((t) => '  "needle": ' + t).join(",\n") + "\n}",
        );
        expect(prettyJson(formatted)).toBe(formatted);
        const index = n % tokens.length;
        const offset =
          2 +
          tokens
            .slice(0, index)
            .reduce((sum, t) => sum + pair(t).length + 1, 0);
        const from =
          5 +
          tokens
            .slice(0, index)
            .reduce((sum, t) => sum + ('  "needle": ' + t + ",\n").length, 0);
        const hit = { match: "needle", offset, version: "v1" };
        expect(locateHit(raw, formatted, "v1", hit)).toEqual({
          from,
          to: from + 6,
        });
      },
    ),
    { numRuns: 250 },
  );
});

test("replacing a document exhaustively respects discard, cancel and save failure", async () => {
  for (const dirty of [true, false])
    for (const choice of [0, 1, 2, -1])
      for (const saved of [true, false]) {
        const calls: string[] = [];
        const result = await confirmReplacement(
          dirty,
          async () => {
            calls.push("prompt");
            return choice;
          },
          async () => {
            calls.push("save");
            return saved;
          },
        );
        expect(result).toBe(!dirty || choice === 1 || (choice === 0 && saved));
        expect(calls).toEqual(
          !dirty ? [] : choice === 0 ? ["prompt", "save"] : ["prompt"],
        );
      }
});

test("arbitrary editor mode sequences preserve the buffer, selection and undo", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__quil);
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("md", "html", "txt", "json"),
      fc.array(fc.constantFrom("split", "focus", "source"), {
        minLength: 1,
        maxLength: 12,
      }),
      fc.string({ minLength: 1, maxLength: 25 }),
      fc.nat(),
      async (ext, modes, word, n) => {
        const result = await page.evaluate(
          ({ ext, modes, word, n }) => {
            const q = (window as any).__quil;
            q.locationReloadDocument(
              ext === "json" ? JSON.stringify({ word }) : word,
              "case." + ext,
            );
            const v = q.view,
              initial = v.state.doc.toString();
            const pos = n % (initial.length + 1);
            v.dispatch({
              changes: { from: pos, insert: "Z" },
              selection: { anchor: pos, head: pos + 1 },
              userEvent: "input",
            });
            for (const mode of modes) q.setMode(mode);
            const { anchor, head } = v.state.selection.main;
            const selected = v.state.doc.sliceString(anchor, head);
            const expected = initial.slice(0, pos) + "Z" + initial.slice(pos);
            const unchanged =
              v.state.doc.toString() === expected && v === q.view;
            q.undo();
            return {
              selected,
              unchanged,
              restored: v.state.doc.toString() === initial,
            };
          },
          { ext, modes, word, n },
        );
        expect(result).toEqual({
          selected: "Z",
          unchanged: true,
          restored: true,
        });
      },
    ),
    { numRuns: 36 },
  );
});

test("subpixel anchor endpoints remain exact down to tiny nonzero spacings", () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 48 }), (bits) => {
      const y = 2 ** -bits;
      const points = [
        { line: 1, y: 0 },
        { line: 2, y },
      ];
      expect(interpolate(points, y, "y", "line")).toBe(2);
      expect(interpolate(points, y / 2, "y", "line")).toBe(1.5);
    }),
    { numRuns: 64 },
  );
});

test("incremental preview reuses equal blocks in document order including duplicates", async ({
  page,
}) => {
  await page.goto("/");
  const blocks = fc.array(fc.constantFrom("one", "two", "three"), {
    maxLength: 24,
  });
  await fc.assert(
    fc.asyncProperty(blocks, blocks, async (before, after) => {
      const result = await page.evaluate(
        async ({ before, after }) => {
          const { patchPreview } = await import("/src/incremental-preview.ts");
          const host = document.createElement("div");
          const html = (words: string[]) =>
            words.map((w) => "<p>" + w + "</p>").join("");
          patchPreview(host, html(before));
          const initial = [...host.children];
          patchPreview(host, html(after));
          const final = [...host.children];
          return {
            text: final.map((el) => el.textContent),
            identity: final.every((el, i) => {
              const word = after[i];
              const ordinal = after
                .slice(0, i)
                .filter((w) => w === word).length;
              const expected = initial.filter(
                (node) => node.textContent === word,
              )[ordinal];
              return expected ? expected === el : !initial.includes(el);
            }),
          };
        },
        { before, after },
      );
      expect(result).toEqual({ text: after, identity: true });
    }),
    { numRuns: 50 },
  );
});

test("shutdown retries drafts after cancel and suppresses retries after close approval", async ({
  browser,
}) => {
  await fc.assert(
    fc.asyncProperty(
      fc.boolean(),
      fc.boolean(),
      fc.integer({ min: 0, max: 3 }),
      fc.boolean(),
      async (dirty, recovery, choice, saved) => {
        const page = await browser.newPage();
        try {
          await page.addInitScript(
            ({ dirty, recovery, choice, saved }) => {
              const w = window as any;
              w.counts = { writes: 0, closed: 0, prompts: 0, saves: 0 };
              w.quil = {
                readRecovery: async () => ({
                  name: "notes.md",
                  text: "Draft",
                  dirty,
                  sessionId: "1",
                }),
                writeRecovery: async () => {
                  w.counts.writes++;
                  return recovery;
                },
                currentWorkspace: async () => null,
                setNavigationVisible: async () => {},
                onCommand: (callback: Function) => {
                  w.command = callback;
                },
                closeReady: async () => {
                  w.counts.closed++;
                },
                confirmClose: async () => {
                  w.counts.prompts++;
                  return choice;
                },
                save: async () => {
                  w.counts.saves++;
                  return saved
                    ? {
                        name: "notes.md",
                        format: {
                          encoding: "UTF-8",
                          bom: false,
                          newline: "\n",
                        },
                      }
                    : null;
                },
              };
            },
            { dirty, recovery, choice, saved },
          );
          await page.goto("/");
          await page.waitForFunction(() => !!(window as any).__quil);
          const counts = await page.evaluate(async () => {
            const w = window as any;
            await w.command("flush-close");
            await new Promise((r) => setTimeout(r, 0));
            const writes = w.counts.writes;
            window.dispatchEvent(new Event("beforeunload"));
            await new Promise((r) => setTimeout(r, 0));
            return { ...w.counts, writes: w.counts.writes - writes };
          });
          const prompt = dirty && !recovery,
            save = prompt && choice < 2,
            close = !prompt || choice === 2 || (save && saved);
          expect(counts).toEqual({
            writes: Number(!close),
            closed: Number(close),
            prompts: Number(prompt),
            saves: Number(save),
          });
        } finally {
          await page.close();
        }
      },
    ),
    {
      numRuns: 12,
      examples: [
        [true, false, 2, false],
        [true, false, 0, false],
        [true, false, 1, true],
        [true, false, 3, false],
        [false, false, 0, false],
      ],
    },
  );
});

test("scroll lookup reads logarithmically many source coordinates", () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 2048 }), fc.nat(), (count, n) => {
      let reads = 0;
      const points = Array.from({ length: count }, (_, i) => ({
        get line() {
          reads++;
          return i + 1;
        },
        y: i * 3,
      }));
      const q = (n % (count + 1)) + 0.5;
      const y = interpolate(points, q, "line", "y");
      expect(y).toBe(Math.min(count - 1, Math.max(0, q - 1)) * 3);
      expect(reads).toBeLessThanOrEqual(Math.floor(Math.log2(count)) + 4);
    }),
    { numRuns: 90, examples: [[2048, 2047]] },
  );
});
