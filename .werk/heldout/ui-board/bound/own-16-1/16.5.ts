// ui-board/16 step 16.5: the address of a step's detail opens with no token, an extra path part or an unknown step name is not found.
import { assert, browser, check, detailFile, pass, pipeline, startBuild, stepEvents, stepIdOf, withServer } from "./box-lib";

check("16.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      startBuild(p, "xb5");
      const out = detailFile(p, "xb5-test.log", "(fail) addr > reads the step [1ms]\n");
      pipeline(p, ...stepEvents({ run: "xb5", pass: 1, step: "check test", from: 0, to: 4, result: "red", gate: "test", cause: "code", detail: out }));
      p.append(
        pass("xb5", 1, { result: "red", gate: { kind: "check", name: "test" }, class: "code" }),
        { type: "build_ended", build: "xb5", result: "capped", reason: "cap", at: new Date().toISOString() },
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped" },
      );
      const q = (step: string) => `run=xb5&step=${encodeURIComponent(step)}`;
      const good = `${url}/api/ticket-step/${encodeURIComponent("app/1")}?${q(stepIdOf("xb5", 1, "check test"))}`;
      const page = await b.newPage();
      const ok = await page.goto(good);
      const body = await page.locator("body").innerText();
      assert(ok?.status() === 200, `the address opens: ${ok?.status()} ${body}`);
      assert(body.includes("addr > reads the step") && body.includes("test") && body.includes("code"), `step detail shown: ${body}`);
      const extra = await page.goto(`${url}/api/ticket-step/${encodeURIComponent("app/1")}/extra?${q(stepIdOf("xb5", 1, "check test"))}`);
      const extraBody = await page.locator("body").innerText();
      assert(extra?.status() === 404, `extra path part is not found: ${extra?.status()} ${extraBody}`);
      assert(!extraBody.includes("addr > reads the step"), `no step detail on the near miss: ${extraBody}`);
      const missing = await page.goto(`${url}/api/ticket-step/${encodeURIComponent("app/1")}?${q("xb5-p1-nothing")}`);
      const missingBody = await page.locator("body").innerText();
      assert(missing?.status() === 404, `unknown step is not found: ${missing?.status()} ${missingBody}`);
      assert(!missingBody.includes("addr > reads the step"), `no step detail for an unknown step: ${missingBody}`);
    });
  } finally {
    await b.close();
  }
});
