// ui-board/16 step 16.3: the grader box shows each card with score and comment, the review box each finding with severity, and the later click replaces the earlier details.
import { assert, browser, check, openPass, pass, pipeline, startBuild, stepEvents, withServer } from "./box-lib";

check("16.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      startBuild(p, "xb3");
      pipeline(
        p,
        ...stepEvents({ run: "xb3", pass: 1, step: "check test", from: 0, to: 4 }),
        ...stepEvents({ run: "xb3", pass: 1, step: "grader", from: 5, to: 15 }),
        ...stepEvents({ run: "xb3", pass: 1, step: "reviewer", from: 16, to: 30 }),
      );
      p.append(
        pass("xb3", 1, {
          result: "red",
          gate: { kind: "grader", card: "card-one" },
          class: "judge",
          grade: {
            lines: [
              { id: "card-one", label: "Card one holds", score: 2, gap: "the header is never read", pass: false },
              { id: "card-two", label: "Card two holds", score: 5, gap: "fine as it is", pass: true },
            ],
            missing: [],
            advice: [],
          },
          review: {
            findings: [
              { area: "safety", severity: "HIGH", file: "a.ts", line: 4, impact: "a crash on empty input", fix: "check for empty" },
              { area: "style", severity: "LOW", file: "b.ts", impact: "a long name", fix: "rename" },
            ],
          },
        }),
        { type: "build_ended", build: "xb3", result: "capped", reason: "cap", at: new Date().toISOString() },
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped" },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 1000 } });
      await openPass(page, url, "app/1", "1 - 1");
      await page.locator('[data-part="box"][data-step="grader"]').click();
      const d = page.locator('[data-part="step-details"]');
      await d.waitFor({ timeout: 20000 });
      const g = await d.innerText();
      assert(g.includes("Card one holds") && g.includes("2/5") && g.includes("the header is never read"), `card one with score and comment: ${g}`);
      assert(g.includes("Card two holds") && g.includes("5/5") && g.includes("fine as it is"), `card two with score and comment: ${g}`);
      await page.locator('[data-part="box"][data-step="reviewer"]').click();
      await page.waitForFunction(() => /HIGH/.test(document.querySelector('[data-part="step-details"]')?.textContent ?? ""), undefined, { timeout: 20000 });
      const r = await page.locator('[data-part="step-details"]').innerText();
      assert(r.includes("HIGH") && r.includes("a crash on empty input"), `finding one: ${r}`);
      assert(r.includes("LOW") && r.includes("a long name"), `finding two: ${r}`);
      assert(!r.includes("Card one holds") && !r.includes("the header is never read"), `grader details replaced: ${r}`);
      assert((await page.locator('[data-part="step-details"]').count()) === 1, "one details block");
    });
  } finally {
    await b.close();
  }
});
