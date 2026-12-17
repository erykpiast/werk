// ui-board/16 step 16.1: a failed pass draws its parallel checks in one column, joined to the grader column, and a click on the red box opens its details.
import { assert, boxInfo, browser, check, detailFile, openPass, pass, pipeline, startBuild, stepEvents, withServer } from "./box-lib";

check("16.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      startBuild(p, "xb1");
      const out = detailFile(p, "xb1-test.log", "(pass) ok one [1ms]\n(fail) parser > reads the header [3ms]\n(fail) parser > reads the body [2ms]\n2 fail\n");
      pipeline(
        p,
        ...stepEvents({ run: "xb1", pass: 1, step: "check types", from: 0, to: 5 }),
        ...stepEvents({ run: "xb1", pass: 1, step: "check test", from: 0, to: 8, result: "red", gate: "test", cause: "code", detail: out }),
        ...stepEvents({ run: "xb1", pass: 1, step: "check lint", from: 0, to: 3 }),
        ...stepEvents({ run: "xb1", pass: 1, step: "grader", from: 9, to: 20 }),
      );
      p.append(
        pass("xb1", 1, { result: "red", gate: { kind: "check", name: "test" }, class: "code" }),
        { type: "build_ended", build: "xb1", result: "capped", reason: "cap", at: new Date().toISOString() },
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped" },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 1000 } });
      await openPass(page, url, "app/1", "1 - 1");
      await page.locator('[data-part="box"]').first().waitFor({ timeout: 20000 });
      const boxes = await boxInfo(page);
      const of = (s: string) => boxes.find((x) => x.step === s);
      const [ty, te, li, gr] = [of("check types"), of("check test"), of("check lint"), of("grader")];
      assert(ty && te && li && gr, `four boxes: ${JSON.stringify(boxes.map((x) => x.step))}`);
      assert(Math.abs(ty.left - te.left) < 2 && Math.abs(te.left - li.left) < 2, `types, test and lint share a column: ${ty.left} ${te.left} ${li.left}`);
      assert(new Set([ty.top, te.top, li.top].map(Math.round)).size === 3, "the three boxes stack");
      assert(gr.left > Math.max(ty.right, te.right, li.right), `grader column is to the right: ${gr.left}`);
      const links = await page.locator('[data-part="box-link"]').count();
      assert(links >= 1, "a line joins the columns");
      const link = await page.locator('[data-part="box-link"]').first().boundingBox();
      assert(link && link.x >= ty.right - 1 && link.x + link.width <= gr.left + 1, `the line sits between the columns: ${JSON.stringify(link)}`);
      for (const x of boxes) {
        assert(x.name !== "" && x.stateText !== "" && x.wall !== "", `box shows name, state and wall time: ${JSON.stringify(x)}`);
      }
      assert(/test/.test(te.name) && /red|fail/i.test(te.stateText) && te.state === "failed", `test box is red: ${JSON.stringify(te)}`);
      assert(/8/.test(te.wall) && /11/.test(gr.wall), `wall times: ${te.wall}, ${gr.wall}`);
      await page.locator('[data-part="box"][data-step="check test"]').click();
      const d = page.locator('[data-part="step-details"]');
      await d.waitFor({ timeout: 20000 });
      const dbox = await d.boundingBox();
      const lowest = Math.max(...boxes.map((x) => x.bottom));
      assert(dbox && dbox.y >= lowest - 1, `details below the boxes: ${dbox?.y} vs ${lowest}`);
      const text = await d.innerText();
      assert(text.includes("parser > reads the header") && text.includes("parser > reads the body"), `failed tests shown: ${text}`);
      assert(/Gate:\s*test/.test(text), `gate shown: ${text}`);
      assert(/Cause:\s*code/.test(text), `cause shown: ${text}`);
    });
  } finally {
    await b.close();
  }
});
