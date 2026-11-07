import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { mainPort } from "./ports";

const SHOTS = "test-results/screens";

const width = (page: Page, pane: "left" | "right") =>
  page.evaluate(
    (name) => (document.querySelector(`[data-pane="${name}"]`) as HTMLElement).offsetWidth,
    pane,
  );

async function drag(page: Page, dx: number) {
  const box = await page.locator('[data-part="pane-handle"]').boundingBox();
  if (!box) throw new Error("no handle");
  const x = box.x + box.width / 2;
  const y = box.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}

test("a drag of 200 pixels to the left widens the chat pane by 200, and a reload keeps it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await page.evaluate(() => localStorage.removeItem("werk.chat-width"));
  await page.reload();
  const before = await width(page, "right");
  await drag(page, -200);
  expect(await width(page, "right")).toBe(before + 200);
  await page.reload();
  await expect(page.locator('[data-pane="right"]')).toBeVisible();
  expect(await width(page, "right")).toBe(before + 200);
  await page.screenshot({ path: `${SHOTS}/resized.png` });
});

test("a drag toward either edge stops at 480 for the left pane and 320 for the chat pane", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await drag(page, -2000);
  expect(await width(page, "left")).toBe(480);
  await drag(page, 2000);
  expect(await width(page, "right")).toBe(320);
});

test("a window narrower than both minimums scrolls sideways and no pane shrinks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto("/map");
  expect(await width(page, "left")).toBeGreaterThanOrEqual(480);
  expect(await width(page, "right")).toBeGreaterThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeGreaterThan(600);
});

test("at 480 pixels the counts and the search lie inside the pane and nothing covers them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await page.goto("/map/what");
  await expect(page.locator('[data-part="counts"] [data-count="cards"]')).toBeVisible();
  expect(await width(page, "left")).toBe(480);
  const pane = await page.locator('[data-pane="left"]').boundingBox();
  const parts = page.locator(
    '[data-part="search"] input, [data-part="counts"] [data-count], [data-part="search"]',
  );
  for (const part of await parts.all()) {
    const box = await part.boundingBox();
    expect(box && pane && box.x >= pane.x && box.x + box.width <= pane.x + pane.width).toBe(true);
    const covered = await part.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !(top && (el === top || el.contains(top)));
    });
    expect(covered).toBe(false);
  }
  await page.screenshot({ path: `${SHOTS}/header-480.png` });
});

test("on a card six levels deep with long titles the breadcrumb line stays one line", async ({
  page,
}) => {
  const log = join(tmpdir(), `werk-e2e-project-${mainPort()}`, ".werk", "log.jsonl");
  let parent = "how";
  const lines: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const id = `deep-${i}`;
    const title = `A very long card title for level ${i} that keeps going well past any breadcrumb box`;
    lines.push(
      JSON.stringify({ type: "added", id, kind: "card", title, why: "w", body: "", parent }),
      JSON.stringify({ type: "accepted", id }),
    );
    parent = id;
  }
  appendFileSync(log, `${lines.join("\n")}\n`);
  await page.setViewportSize({ width: 800, height: 800 });
  await page.goto("/map/deep-5");
  const crumbs = page.locator('[data-part="crumbs"]');
  await expect(crumbs.locator('[data-part="scope-card"]')).toContainText("level 5");
  expect((await crumbs.locator("nav").boundingBox())?.height).toBeLessThanOrEqual(40);
  const fits = await crumbs.locator("nav > *").evaluateAll((els) =>
    els.every((el) => {
      const nav = (el.parentElement as HTMLElement).getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return r.right <= nav.right + 0.5 && r.left >= nav.left - 0.5;
    }),
  );
  expect(fits).toBe(true);
  await page.screenshot({ path: `${SHOTS}/crumbs-deep.png` });
});

test("the header has no project switcher and no view tab", async ({ page }) => {
  await page.goto("/map");
  await expect(page.locator("header").getByRole("tab")).toHaveCount(0);
  await expect(page.locator("header").getByRole("button")).toHaveCount(0);
});
