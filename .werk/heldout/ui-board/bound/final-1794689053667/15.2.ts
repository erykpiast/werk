// ui-board/15 step 15.2: tabs are red when failed, green when passed, blue when running, grey when not started.
import { assert, browser, buildEnd, buildStart, check, hoursAgo, pipeline, planAt, record, rgb, tabs, ticketUrl, withServer } from "./pass-tabs-lib";

check("15.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "Every state", [], hoursAgo(9));
      p.append(
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        buildStart("sb1", "app/1", hoursAgo(8)),
        record("sb1", 1, "red", hoursAgo(7)),
        record("sb1", 2, "green", hoursAgo(6)),
        buildEnd("sb1", hoursAgo(5)),
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped", at: hoursAgo(4) },
        { type: "ticket_moved", id: "app/1", to: "building", actor: "you", at: hoursAgo(1) },
        buildStart("sb2", "app/1", hoursAgo(1)),
      );
      // Pass 3 of the first build started a step and has no record: it has not started a result.
      pipeline(p, { type: "step_started", run: "sb1", stepId: "sb1-p3-builder", step: "builder", pass: 3, at: hoursAgo(4.5) });
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const all = await tabs(page);
      const info = await all.evaluateAll((els) =>
        els.map((e) => ({ label: e.textContent?.trim(), color: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor, border: getComputedStyle(e).borderTopColor })),
      );
      const of = (label: string) => info.find((i) => i.label === label);
      const hue = (css: string) => { const [r, g, bl] = rgb(css); return { r, g, bl }; };
      const f = of("1 - 1"), g = of("1 - 2"), n = of("1 - 3"), r = of("2 - 1");
      assert(f && g && n && r, `four tabs: ${JSON.stringify(info)}`);
      const red = hue(f.color); assert(red.r > red.g + 40 && red.r > red.bl + 40, `failed red: ${f.color}`);
      const green = hue(g.color); assert(green.g > green.r + 20 && green.g > green.bl + 10, `passed green: ${g.color}`);
      const blue = hue(r.color); assert(blue.bl > blue.r + 40 && blue.bl > blue.g, `running blue: ${r.color}`);
      const grey = hue(n.color); assert(Math.max(grey.r, grey.g, grey.bl) - Math.min(grey.r, grey.g, grey.bl) < 30, `not-started grey: ${n.color}`);
    });
  } finally {
    await b.close();
  }
});
