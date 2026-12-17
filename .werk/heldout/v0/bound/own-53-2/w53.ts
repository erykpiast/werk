// v0/53 steps: the Build press, the plan card above the board, Resume and the confirmed Stop, in a real browser on a copy of the base project,
// served by this checkout's own core. A press starts a real plan process. Its builder is a stub that never ends (w53-bin/claude), so a ticket stays in building.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  appendBoard,
  baseEnv,
  boardEvent,
  check,
  copyBase,
  isAlive,
  mapTools,
  newPage,
  readBoardLog,
  run,
  scratchDir,
  serve,
  targetRepo,
  TICKET,
  until,
  werk,
  writeTickets,
} from "./w53_common";

const scenario = process.argv[2] as string;
const T = 60000;
let work = "";
let url = "";
const env = baseEnv();
const pidFile = join(scratchDir("werk-w53-pids-"), "builders");
env.W53_PIDS = pidFile;
const builders = (): number[] =>
  existsSync(pidFile)
    ? readFileSync(pidFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map(Number)
    : [];

/** A decided card `shop` with a ticket folder of two tickets that share a module, so one builds while the other waits in ready, and a target repository. */
function shopProject() {
  work = copyBase();
  const { decided, ok } = mapTools(work, env);
  decided("shop", "Checkout retries a failed payment");
  writeTickets(work, "shop", { "01-one.md": TICKET("One", "shop"), "02-two.md": TICKET("Two", "shop") });
  targetRepo(work, env);
  return { decided, ok };
}
const card = (page: Page, plan = "plan-shop") => page.locator(`[data-plan-card="${plan}"]`);
const ticket = (page: Page, id: string) => page.locator(`[data-ticket="${id}"]`);
const planEvents = async (type: string) => (await readBoardLog(work)).filter((e) => e.type === type);

/** The person presses Build on the map card, and waits until the page shows the planning marker. */
async function pressBuild(page: Page) {
  await page.goto(`${url}/map/shop`);
  const button = page.locator('[data-build="shop"]');
  await button.waitFor({ timeout: T });
  check((await button.innerText()).trim() === "Build" && (await button.isEnabled()), "the Build button is not offered on the decided card");
  await button.click();
  await page.locator('[data-marker="planning"]').waitFor({ timeout: T });
}
/** Opens the board and waits until the plan card shows building and one ticket builds. */
async function boardBuilding(page: Page) {
  await page.goto(`${url}/board`);
  await card(page).waitFor({ timeout: T });
  await page.locator(`[data-plan-card="plan-shop"][data-state="building"]`).waitFor({ timeout: T });
  await page.locator('[data-column-cards="building"] [data-ticket="shop/01"]').waitFor({ timeout: T });
}

await run(
  () => work,
  async () => {
    if (scenario === "53.1") {
      shopProject();
      url = await serve(work, env);
      const page = await newPage();
      await page.goto(`${url}/map/shop`);
      await page.locator('[data-build="shop"]').waitFor({ timeout: T });
      await pressBuild(page);

      // The root card of the subtree shows a planning marker that links to the plan card, and no longer offers Build.
      const marker = page.locator('[data-marker="planning"]');
      check((await marker.getAttribute("href")) === "/board#plan-shop", `planning marker href: ${await marker.getAttribute("href")}`);
      check((await page.locator('[data-build-action="build"]').count()) === 0, "the map card still offers Build");
      check(!(await page.locator('[data-build="shop"]').innerText()).includes("Build"), "the map card control still says Build");

      // The plan card is in the row above the columns, names and links the subtree, and shows building and the ticket count.
      await boardBuilding(page);
      const plans = page.locator('[data-board="plans"]');
      const cols = page.locator('[data-board="columns"]');
      check((await plans.locator('[data-plan-card="plan-shop"]').count()) === 1, "the plan card is not in the plan row");
      const plansBox = await plans.boundingBox();
      const colsBox = await cols.boundingBox();
      check(plansBox && colsBox && plansBox.y + plansBox.height <= colsBox.y + 1, `the plan row is not above the columns: ${JSON.stringify([plansBox, colsBox])}`);
      const link = card(page).locator('[data-link="subtree"]');
      check((await link.innerText()).trim() === "shop", `subtree name: ${await link.innerText()}`);
      check((await link.getAttribute("href")) === "/map/shop", `subtree link: ${await link.getAttribute("href")}`);
      check((await card(page).locator("[data-chip-state]").innerText()).trim() === "building", "the plan card does not show building");
      const detail = await card(page).locator('[data-text="detail"]').innerText();
      check(/of 2 tickets/.test(detail), `the plan card does not show the number of tickets: ${detail}`);

      // The tickets that the press placed link to the plan card, and the one that waits is in the ready column.
      for (const id of ["shop/01", "shop/02"]) {
        const href = await ticket(page, id).locator('[data-link="plan"]').getAttribute("href");
        check(href === "/board#plan-shop", `${id} links to the plan card: ${href}`);
      }
      check((await page.locator('[data-column-cards="ready"] [data-ticket="shop/02"]').count()) === 1, "a placed ticket is not in the ready column");
      // Both tickets went on the board in ready, placed by this press: no move precedes the run's own trigger.
      const log = await readBoardLog(work);
      const planned = log.filter((e) => e.type === "board:planned");
      check(planned.length === 2 && planned.every((e) => e.plan === "plan-shop" && (e.blockedBy ?? []).length === 0), `placed tickets: ${JSON.stringify(planned)}`);
      const firstMove = log.find((e) => e.type === "board:moved");
      check(firstMove?.maker === "trigger" && firstMove.to === "building", `first move: ${JSON.stringify(firstMove)}`);
      check(log.filter((e) => e.type === "board:plan-started").length === 1, "more than one plan started");
    } else if (scenario === "53.2") {
      const { decided, ok } = shopProject();
      void decided;
      ok("add", "retry-delay", "--title", "A retry waits before it runs", "--why", "Why.", "--parent", "shop", "--who", "you");
      ok("accept", "retry-delay", "--actor", "you");
      check(ok("show", "retry-delay").includes("status: open"), "the child card is not open");
      url = await serve(work, env);
      const page = await newPage();
      await page.goto(`${url}/map/shop`);
      const control = page.locator('[data-build-control="shop"]');
      await control.waitFor({ timeout: T });
      const button = control.locator("[data-build]");
      check((await button.innerText()).trim() === "Build", `the button: ${await button.innerText()}`);
      check(await button.isDisabled(), "the Build button is not grey (disabled)");
      check((await control.getAttribute("data-grey")) !== null, "the control has no grey mark");
      const reason = await control.locator('[data-text="build-reason"]').innerText();
      check(reason.includes("#retry-delay"), `the reason does not name the open child: ${reason}`);
      check(((await button.getAttribute("title")) ?? "").includes("#retry-delay"), "the title of the button does not name the open child");
      // A press on a grey button: the page ignores it, and the core starts nothing.
      await button.click({ force: true, timeout: 3000 }).catch(() => {});
      await Bun.sleep(2500);
      check((await planEvents("board:plan-started")).length === 0, "a plan started");
      check((await planEvents("board:run-started")).length === 0, "a run started");
      await page.goto(`${url}/board`);
      await page.locator('[data-board="columns"]').waitFor({ timeout: T });
      check((await page.locator("[data-plan-card]").count()) === 0, "a plan card was added");
    } else if (scenario === "53.3") {
      shopProject();
      url = await serve(work, env);
      const page = await newPage();
      await pressBuild(page);
      await boardBuilding(page);
      check((await page.locator('[data-column-cards="ready"] [data-ticket="shop/02"]').count()) === 1, "the ready ticket is missing");
      const controlOk = async (where: string, scope: ReturnType<Page["locator"]>) => {
        const button = scope.locator('[data-build="shop"]');
        check((await button.count()) === 1, `${where}: no single control`);
        check((await button.innerText()).trim() === "Resume", `${where}: control says ${await button.innerText()}`);
        check(await button.isDisabled(), `${where}: Resume is enabled`);
        check((await scope.getByText("Restart").count()) === 0, `${where}: Restart is shown`);
        check((await scope.locator('[data-build-action="build"]').count()) === 0, `${where}: Build is shown`);
        const reason = await scope.locator('[data-text="build-reason"]').innerText();
        check(/Blocked by the run on Checkout retries a failed payment/.test(reason), `${where}: the reason does not name the run: ${reason}`);
        const blocking = scope.locator('[data-link="blocking-plan"]');
        check((await blocking.getAttribute("href")) === "/board#plan-shop", `${where}: blocking link ${await blocking.getAttribute("href")}`);
      };
      await controlOk("plan card", card(page));
      const runsBefore = (await planEvents("board:run-started")).length;
      check(runsBefore === 1, `runs before: ${runsBefore}`);
      await card(page).locator('[data-build="shop"]').click({ force: true, timeout: 3000 }).catch(() => {});
      await page.goto(`${url}/map/shop`);
      await page.locator('[data-build="shop"]').waitFor({ timeout: T });
      await controlOk("map card", page.locator('[data-build-control="shop"]'));
      await page.locator('[data-build="shop"]').click({ force: true, timeout: 3000 }).catch(() => {});
      await Bun.sleep(3000);
      check((await planEvents("board:run-started")).length === 1, "a second run started");
      check((await planEvents("board:plan-started")).length === 1, "a second plan started");
      await page.goto(`${url}/board`);
      await card(page).waitFor({ timeout: T });
      check((await page.locator("[data-plan-card]").count()) === 1, "the board shows more than one plan card");
      check((await card(page).getAttribute("data-state")) === "building", "the plan card is no longer building");
    } else if (scenario === "53.4") {
      shopProject();
      const { ok } = mapTools(work, env);
      void ok;
      // The state that a stopped run leaves: the plan ended stopped, its run stopped, ticket 01 is ready, and ticket 02 merged and is done.
      const plan = "plan-shop";
      const commit = "abc";
      appendBoard(work, [
        boardEvent("board:plan-started", { plan, subtree: "shop", pid: 999999999, commit }),
        boardEvent("board:plan-step", { plan, step: "placing" }),
        boardEvent("board:planned", { id: "shop/01", title: "One", blockedBy: [], touches: ["checkout"], cites: { shop: 6 }, plan }),
        boardEvent("board:planned", { id: "shop/02", title: "Two", blockedBy: [], touches: ["other"], cites: { shop: 6 }, plan }),
        boardEvent("board:run-started", { run: "shop.r1", subtree: "shop", pid: 999999999, commit, plan }),
        boardEvent("board:moved", { id: "shop/02", to: "building", maker: "trigger", reason: "the run builds it", run: "shop.r1" }),
        boardEvent("board:moved", { id: "shop/02", to: "merging", maker: "builder-loop", reason: "green" }),
        boardEvent("board:moved", { id: "shop/02", to: "done", maker: "merge-loop", reason: "merged" }),
        boardEvent("board:run-stopped", { run: "shop.r1", reason: "a person stopped the run" }),
        boardEvent("board:plan-ended", { plan, result: "stopped", reason: "stopped by a person" }),
      ]);
      url = await serve(work, env);
      const page = await newPage();
      await page.goto(`${url}/board`);
      await page.locator(`[data-plan-card="plan-shop"][data-state="stopped"]`).waitFor({ timeout: T });
      check((await page.locator('[data-column-cards="ready"] [data-ticket="shop/01"]').count()) === 1, "ticket 01 is not in ready");
      check((await page.locator('[data-column-cards="done"] [data-ticket="shop/02"]').count()) === 1, "ticket 02 is not in done");
      await page.goto(`${url}/map/shop`);
      const button = page.locator('[data-build="shop"]');
      await button.waitFor({ timeout: T });
      check((await button.innerText()).trim() === "Resume" && (await button.isEnabled()), `the control: ${await button.innerText()}`);
      await button.click();
      await page.locator('[data-marker="planning"]').waitFor({ timeout: T });
      await page.goto(`${url}/board`);
      await page.locator(`[data-plan-card="plan-shop"][data-state="building"]`).waitFor({ timeout: T });
      await page.locator('[data-column-cards="building"] [data-ticket="shop/01"]').waitFor({ timeout: T });
      check((await page.locator('[data-column-cards="done"] [data-ticket="shop/02"]').count()) === 1, "the done ticket did not stay done");
      const ids = await page.locator("[data-ticket]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.ticket));
      check(ids.length === 2 && new Set(ids).size === 2, `the board tickets: ${JSON.stringify(ids)}`);
      check((await page.locator("[data-plan-card]").count()) === 1, "the board shows a second plan card");
      const planned = await planEvents("board:planned");
      check(planned.length === 2, `a second ticket set was placed: ${planned.length} planned events`);
      check(builders().length >= 1, "no builder started for the ready ticket");
    } else if (scenario === "53.5") {
      shopProject();
      url = await serve(work, env);
      const page = await newPage();
      await pressBuild(page);
      await boardBuilding(page);
      await until(() => builders().length >= 1, "the builder of the ticket");
      const pids = builders();
      const c = card(page);
      await c.locator('[data-action="stop"]').click();
      const confirm = c.locator('[data-confirm="stop"]');
      await confirm.waitFor({ timeout: T });
      const text = await confirm.innerText();
      check(/shop/.test(text) && /whole/.test(text) && /ends/.test(text) && /tickets stay/.test(text), `the confirmation text: ${text}`);
      await c.locator('[data-action="keep-running"]').click();
      await confirm.waitFor({ state: "detached", timeout: T });
      check((await page.locator('[data-column-cards="building"] [data-ticket="shop/01"]').count()) === 1, "the ticket left building after Keep running");
      check((await c.getAttribute("data-state")) === "building", "the plan card stopped after Keep running");
      check(pids.every(isAlive), "the builder ended after Keep running");
      await c.locator('[data-action="stop"]').click();
      await c.locator('[data-action="confirm-stop"]').click();
      await page.locator(`[data-plan-card="plan-shop"][data-state="stopped"]`).waitFor({ timeout: T });
      check(/stopped by a person/.test(await c.locator('[data-text="reason"]').innerText()), "the reason is not that a person stopped it");
      await page.locator('[data-column-cards="ready"] [data-ticket="shop/01"]').waitFor({ timeout: T });
      check((await page.locator('[data-column-cards="building"] [data-ticket]').count()) === 0, "a ticket is still in building");
      check((await c.locator('[data-action="stop"]').count()) === 0, "the card still shows a Stop control");
      await until(() => pids.every((p) => !isAlive(p)), "the builder to end");
    } else if (scenario === "53.6") {
      shopProject();
      url = await serve(work, env);
      const page = await newPage();
      await pressBuild(page);
      await boardBuilding(page);
      const started = (await planEvents("board:plan-started"))[0];
      const pid = started?.pid as number;
      check(isAlive(pid), "the process of the plan is not alive");
      process.kill(pid, "SIGKILL");
      await until(() => !isAlive(pid), "the process to end");
      check((await planEvents("board:plan-ended")).length === 0, "the process wrote an end");
      await page.reload();
      await card(page).waitFor({ timeout: T });
      await page.locator(`[data-plan-card="plan-shop"][data-state="stopped"]`).waitFor({ timeout: T });
      check((await card(page).locator('[data-action="stop"]').count()) === 0, "the plan card still shows a Stop control");
      await page.goto(`${url}/map/shop`);
      const button = page.locator('[data-build="shop"]');
      await button.waitFor({ timeout: T });
      check((await button.innerText()).trim() === "Resume", `the control says ${await button.innerText()}`);
      check(await button.isEnabled(), `Resume is grey: ${await page.locator('[data-build-control="shop"]').innerText()}`);
      await button.click();
      await page.locator('[data-marker="planning"]').waitFor({ timeout: T });
      await page.goto(`${url}/board`);
      await page.locator(`[data-plan-card="plan-shop"][data-state="building"]`).waitFor({ timeout: T });
    } else throw new Error(`no scenario ${scenario}`);
  },
);
