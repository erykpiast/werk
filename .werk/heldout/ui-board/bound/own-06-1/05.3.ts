// ui-board/05 step 05.3: a run on an ancestor disables Resume and Restart… on both cards, names the run with a link to its plan card, and a live refresh enables them when it ends.
import {
  assert,
  browser,
  check,
  decide,
  livePid,
  mapCard,
  moved,
  planCardOf,
  planned,
  runStarted,
  toDone,
  until,
  withServer,
} from "./resume-lib";

check("05.3", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withServer(async (p, url) => {
      decide(p, "billing", "app");
      decide(p, "invoices", "billing");
      p.append(
        planned("billing/1", "Billing done ticket"),
        planned("invoices/3", "Ticket 3"),
        planned("invoices/4", "Ticket 4"),
        planned("invoices/5", "Ticket 5"),
      );
      p.append(...toDone("billing/1"));
      p.append(
        { ...runStarted("inv-old", "invoices", 1), pid: 2147483000 },
        { type: "run_ended", run: "inv-old", how: "stopped", reason: "stopped by SIGINT" },
        runStarted("bill-run", "billing", live.pid),
      );
      void moved;
      const wide = { width: 1800, height: 900 };
      const mapPage = await b.newPage({ viewport: wide });
      await mapPage.goto(`${url}/map/invoices`);
      const hero = mapCard(mapPage, "invoices");
      await hero.waitFor({ timeout: 20000 });
      const blocked = hero.locator('[data-part="blocked-by"]');
      await blocked.waitFor({ timeout: 20000 });
      const mt = (await hero.innerText()).replace(/\s+/g, " ");
      assert(/Resume/.test(mt) && /Restart…/.test(mt), `visible: ${mt}`);
      assert(await hero.locator('[data-action="resume"]').isDisabled(), "map Resume disabled");
      assert(await hero.locator('[data-action="restart"]').isDisabled(), "map Restart… disabled");
      assert(
        /Blocked by the run on billing/i.test((await blocked.innerText()).replace(/\s+/g, " ")),
        `map blocked text: ${await blocked.innerText()}`,
      );
      const link = blocked.locator("a");
      assert(
        (await link.innerText()).trim().toLowerCase() === "billing",
        `link text: ${await link.innerText()}`,
      );
      assert(
        ((await link.getAttribute("href")) ?? "").includes("billing"),
        `link href: ${await link.getAttribute("href")}`,
      );

      const boardPage = await b.newPage({ viewport: wide });
      await boardPage.goto(`${url}/board`);
      const card = planCardOf(boardPage, "invoices");
      await card.waitFor({ timeout: 20000 });
      await card.locator('[data-part="blocked-by"]').waitFor({ timeout: 20000 });
      assert(await card.locator('[data-action="resume"]').isDisabled(), "plan Resume disabled");
      assert(await card.locator('[data-action="restart"]').isDisabled(), "plan Restart… disabled");
      const pt = (await card.locator('[data-part="blocked-by"]').innerText()).replace(/\s+/g, " ");
      const mtxt = (await blocked.innerText()).replace(/\s+/g, " ");
      assert(
        pt === mtxt && /Blocked by the run on/.test(pt),
        `same text on both cards: "${pt}" vs "${mtxt}"`,
      );

      // Following the link of the map card opens the board on the plan card of billing.
      const follow = await b.newPage({ viewport: wide });
      await follow.goto(`${url}/map/invoices`);
      await mapCard(follow, "invoices").locator('[data-part="blocked-by"] a').click();
      await until(
        "the plan card of billing selected",
        async () => (await planCardOf(follow, "billing").getAttribute("data-selected")) === "true",
      );
      assert(follow.url().includes("/board"), `on the board: ${follow.url()}`);
      // The plan card's own link does the same.
      await card.locator('[data-part="blocked-by"] a').click();
      await until(
        "the plan card of billing selected from the plan card",
        async () =>
          (await planCardOf(boardPage, "billing").getAttribute("data-selected")) === "true",
      );

      // The run ends; both open cards refresh with no reload.
      p.append({ type: "run_ended", run: "bill-run", how: "stopped", reason: "test over" });
      await until(
        "map Resume enabled",
        async () => await hero.locator('[data-action="resume"]').isEnabled(),
        20000,
      );
      assert(await hero.locator('[data-action="restart"]').isEnabled(), "map Restart… enabled");
      assert(
        (await hero.locator('[data-part="blocked-by"]').count()) === 0,
        "map blocked text gone",
      );
      await until(
        "plan Resume enabled",
        async () => await card.locator('[data-action="resume"]').isEnabled(),
        20000,
      );
      assert(await card.locator('[data-action="restart"]').isEnabled(), "plan Restart… enabled");
      assert(
        (await card.locator('[data-part="blocked-by"]').count()) === 0,
        "plan blocked text gone",
      );
      assert(
        !/Blocked by the run on/.test(await mapPage.locator("body").innerText()),
        "text gone from the map page",
      );
      assert(
        !/Blocked by the run on/.test(await boardPage.locator("body").innerText()),
        "text gone from the board page",
      );
    });
  } finally {
    live.stop();
    await b.close();
  }
});
