// ui-board/16 step 16.2: a pass that stopped at lint draws the grader and review boxes dashed, in the columns of the earlier pass.
import { assert, boxInfo, browser, check, openPass, pass, pipeline, startBuild, stepEvents, withServer } from "./box-lib";

check("16.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      startBuild(p, "xb2");
      const full = (n: number, o: number) => [
        ...stepEvents({ run: "xb2", pass: n, step: "check types", from: o, to: o + 5 }),
        ...stepEvents({ run: "xb2", pass: n, step: "check test", from: o, to: o + 8 }),
        ...stepEvents({ run: "xb2", pass: n, step: "check lint", from: o, to: o + 3 }),
        ...stepEvents({ run: "xb2", pass: n, step: "grader", from: o + 9, to: o + 20 }),
        ...stepEvents({ run: "xb2", pass: n, step: "reviewer", from: o + 21, to: o + 40 }),
      ];
      pipeline(
        p,
        ...full(1, 0),
        ...stepEvents({ run: "xb2", pass: 2, step: "check types", from: 100, to: 105 }),
        ...stepEvents({ run: "xb2", pass: 2, step: "check test", from: 100, to: 108 }),
        ...stepEvents({ run: "xb2", pass: 2, step: "check lint", from: 100, to: 103, result: "red", gate: "lint", cause: "code" }),
      );
      p.append(
        pass("xb2", 1, { result: "red", gate: { kind: "review", area: "tests", severity: "HIGH" }, class: "judge", review: { findings: [{ area: "tests", severity: "HIGH", file: "a.ts", impact: "x", fix: "y" }] } }),
        pass("xb2", 2, { result: "red", gate: { kind: "check", name: "lint" }, class: "code" }),
        { type: "build_ended", build: "xb2", result: "capped", reason: "cap", at: new Date().toISOString() },
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped" },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 1000 } });
      await openPass(page, url, "app/1", "1 - 1");
      await page.locator('[data-part="box"]').first().waitFor({ timeout: 20000 });
      const earlier = await boxInfo(page);
      await page.locator('[data-part="pass-tab"][data-pass="1 - 2"]').click();
      await page.waitForFunction(() => document.querySelectorAll('[data-part="box"][data-dashed="true"]').length > 0, undefined, { timeout: 20000 });
      const latest = await boxInfo(page);
      const e = (s: string) => earlier.find((x) => x.step === s);
      const l = (s: string) => latest.find((x) => x.step === s);
      for (const s of ["grader", "reviewer"]) {
        const x = l(s);
        assert(x && x.dashed === "true" && x.borderStyle === "dashed", `${s} dashed: ${JSON.stringify(x)}`);
        assert(x.wall === "", `${s} shows no wall time: "${x.wall}"`);
        assert(e(s) && Math.abs(x.left - (e(s)?.left ?? -1)) < 2, `${s} in the same column as before: ${x.left} vs ${e(s)?.left}`);
      }
      for (const s of ["check types", "check test", "check lint"]) {
        const x = l(s);
        assert(x && x.dashed === "false" && x.borderStyle !== "dashed", `${s} solid: ${JSON.stringify(x)}`);
        assert(x.wall !== "" && x.stateText !== "", `${s} shows state and wall time: ${JSON.stringify(x)}`);
        assert(e(s) && Math.abs(x.left - (e(s)?.left ?? -1)) < 2, `${s} in the same column as before`);
      }
      assert(l("check lint")?.state === "failed", "lint is red");
    });
  } finally {
    await b.close();
  }
});
