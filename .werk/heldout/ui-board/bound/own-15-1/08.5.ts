// ui-board/08 step 08.5: cards stay whole in a 200 pixel column, in light and dark.
import {
  assert, browser, buildStart, cardBoxes, check, doneWithHeldOut, livePid, move, plan, planEnd, planStart, redPass, runStart, sessionStart, withBoard,
} from "./card-lib";

const LONG = "A very long title that has to wrap inside a narrow column and never spill out of its card box whatever the theme is";

check("08.5", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withBoard(async (p, url) => {
      p.append(planStart("p1", "app", live.pid), planEnd("p1"), runStart("r1", "app", live.pid, "p1"));
      p.append(plan("app/9", "Open blocker", { plan: "p1" }));
      // live dot, retries and plan icon on a building ticket
      p.append(plan("app/1", LONG, { plan: "p1" }), move("app/1", "building"), sessionStart("s1", "app/1", live.pid));
      p.append(buildStart("b1", "app/1", live.pid), redPass("b1", 1), redPass("b1", 2));
      // blockers, archived icon, retries, plan icon, and the trigger when the product draws it
      p.append(plan("app/2", LONG, { plan: "p1", blockedBy: ["app/9"] }));
      p.append(buildStart("b2", "app/2", live.pid), redPass("b2", 1), redPass("b2", 2));
      p.append({ type: "ticket_archived", id: "app/2", actor: "you", reason: "n" });
      p.append(plan("app/3", LONG, { plan: "p1", blockedBy: ["app/9"] }));
      // held-out marks, retries and plan icon on a done ticket
      p.append(plan("app/4", LONG, { plan: "p1" }));
      doneWithHeldOut(p, "app/4", live.pid, ["red", "red", "not-run"]);
      const page = await b.newPage({ viewport: { width: 700, height: 900 } });
      await page.goto(`${url}/board`);
      await page.locator('[data-ticket="app/4"]').waitFor({ timeout: 20000 });
      await page.locator('[data-ticket="app/1"] [data-part="pulse"]').waitFor({ timeout: 20000 });
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        const widths = await page.evaluate(() =>
          [...document.querySelectorAll("[data-column]")].map((c) => Math.round(c.getBoundingClientRect().width)),
        );
        assert(widths.every((w) => w === 200), `${scheme}: columns are 200 wide: ${widths}`);
        const heights: number[] = [];
        for (const id of ["app/1", "app/2", "app/3", "app/4"]) {
          const { card, parts } = await cardBoxes(page, id);
          heights.push(Math.round(card.h * 10) / 10);
          const title = parts.find((x) => x.part === "ticket-title") as (typeof parts)[number];
          assert(title.r <= card.r + 0.5 && title.b <= card.b + 0.5, `${scheme} ${id}: title inside card`);
          assert(!title.over, `${scheme} ${id}: title text does not spill sideways`);
          const ticketId = parts.find((x) => x.part === "ticket-id") as (typeof parts)[number];
          const icons = parts.filter((x) => !["ticket-id", "ticket-title", "ticket-open"].includes(x.part));
          assert(icons.length > 0, `${scheme} ${id}: has icons`);
          for (const icon of icons) {
            assert(icon.x >= card.x - 0.5 && icon.r <= card.r + 0.5 && icon.y >= card.y - 0.5 && icon.b <= card.b + 0.5, `${scheme} ${id} ${icon.part}: whole inside the card ${JSON.stringify({ icon, card })}`);
            if (icon.part !== "pulse") assert(icon.x >= ticketId.r - 0.5, `${scheme} ${id} ${icon.part}: does not overlap the id ${JSON.stringify({ icon, ticketId })}`);
            else assert(icon.r <= ticketId.x + 0.5, `${scheme} ${id}: dot does not overlap the id`);
            assert(icon.w > 0 && icon.h > 0, `${scheme} ${id} ${icon.part}: has a size`);
          }
        }
        assert(new Set(heights).size === 1, `${scheme}: same heights ${heights}`);
      }
    });
  } finally {
    live.stop();
    await b.close();
  }
});
