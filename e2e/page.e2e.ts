import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { mainPort } from "./ports";

const SHOTS = "test-results/screens";

test("the home shows what and how in two columns", async ({ page }) => {
  await page.goto("/map");
  const what = page.locator('[data-root="what"]');
  const how = page.locator('[data-root="how"]');
  await expect(what.getByRole("heading")).toContainText("requirements");
  await expect(how.getByRole("heading")).toContainText("build rules");
  await expect(
    what.getByRole("link", { name: "Checkout retries a failed payment once" }),
  ).toBeVisible();
  const [a, b] = await Promise.all([what.boundingBox(), how.boundingBox()]);
  expect(a && b && a.y === b.y && a.x < b.x).toBe(true);
  await page.screenshot({ path: `${SHOTS}/home.png` });
});

test("a click on how opens its address with no page load, and Back returns to the home", async ({
  page,
}) => {
  await page.goto("/map");
  await page.evaluate(() => {
    (window as unknown as { marker: string }).marker = "same-document";
  });
  await page
    .locator('[data-root="how"]')
    .getByRole("link", { name: /build rules/ })
    .click();
  await expect(page).toHaveURL(/\/map\/how$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("build rules");
  await expect(
    page.locator('a[data-kind="card"]', { hasText: "The client is React" }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/card-how.png` });

  await page.goBack();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.locator('[data-view="home"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { marker: string }).marker)).toBe(
    "same-document",
  );
});

test("an address with an unknown id shows the not-found page", async ({ page }) => {
  await page.goto("/map/no-such-card");
  await expect(page.getByRole("heading", { name: "Card not found" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/not-found.png` });
});

test("a reload of the bare address opens the last card that opened, with no draw of the home first", async ({
  page,
}) => {
  await page.goto("/map/checkout");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Checkout retries");
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('[data-view="home"]')) {
        (window as unknown as { homeDrawn: boolean }).homeDrawn = true;
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/map\/checkout$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Checkout retries");
  expect(await page.evaluate(() => (window as unknown as { homeDrawn?: boolean }).homeDrawn)).toBe(
    undefined,
  );
});

test("on a card three levels down the breadcrumbs stay on one line, and the overlay shows the full path", async ({
  page,
}) => {
  await page.goto("/map/retry-delay");
  const crumbs = page.locator('[data-part="crumbs"]');
  await expect(crumbs.locator('[data-part="scope-card"]')).toHaveText(
    /The retry waits two seconds/,
  );
  const box = await crumbs.locator("nav").boundingBox();
  expect(box?.height).toBeLessThanOrEqual(40);
  await expect(page.locator('[data-part="crumbs-overlay"]')).toHaveCount(0);
  await crumbs.hover();
  const overlay = page.locator('[data-part="crumbs-overlay"]');
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText("Home");
  await page.screenshot({ path: `${SHOTS}/crumbs-overlay.png` });
  await overlay.getByRole("link", { name: "Checkout retries a failed payment once" }).click();
  await expect(page).toHaveURL(/\/map\/checkout$/);
});

test("the header counts of what match the rollup, and the search opens a card by its id", async ({
  page,
}) => {
  await page.goto("/map/what");
  await expect(page.locator('[data-part="counts"] [data-count="cards"]')).toHaveText("3");
  const input = page.getByRole("combobox", { name: "Search the map" });
  await input.fill("#how");
  const first = page.locator("[data-result]").first();
  await expect(first).toHaveAttribute("data-result", "how");
  await page.screenshot({ path: `${SHOTS}/search.png` });
  await input.press("Enter");
  await expect(page).toHaveURL(/\/map\/how$/);
  await input.fill("retr");
  await expect(page.locator("[data-result]")).toHaveCount(2);
});

test("a card added to the log from outside shows with its count, with no reload", async ({
  page,
}) => {
  const log = join(tmpdir(), `werk-e2e-project-${mainPort()}`, ".werk", "log.jsonl");
  await page.goto("/map/what");
  await page.evaluate(() => {
    (window as unknown as { marker: string }).marker = "same-document";
  });
  await expect(page.locator('[data-part="counts"] [data-count="cards"]')).toHaveText("3");
  appendFileSync(
    log,
    `${JSON.stringify({ type: "added", id: "fresh", kind: "card", title: "A fresh child", why: "w", body: "", parent: "what" })}\n${JSON.stringify({ type: "accepted", id: "fresh" })}\n`,
  );
  await expect(page.locator('a[data-kind="card"]', { hasText: "A fresh child" })).toBeVisible();
  await expect(page.locator('[data-part="counts"] [data-count="cards"]')).toHaveText("4");
  expect(await page.evaluate(() => (window as unknown as { marker: string }).marker)).toBe(
    "same-document",
  );
});

test("a card page opens with the hero tags, then the kill row, the counts and the sub-card tile", async ({
  page,
}) => {
  await page.goto("/map/checkout");
  const hero = page.locator('[data-part="hero"]');
  await expect(hero.locator('[data-tag="id"]')).toHaveText("checkout");
  await expect(hero.locator('[data-tag="status"]')).toHaveText("open");
  await expect(hero.locator('[data-part="count"]')).toContainText(
    "this card and everything below it",
  );
  await expect(page.locator('[data-part="kill-row"]')).toHaveCount(1);
  const tile = page.locator("a.tile", { hasText: "The retry waits two seconds" });
  await expect(tile).toContainText("0 below");
  await tile.click();
  await expect(page).toHaveURL(/\/map\/retry-delay$/);
  await page.screenshot({ path: `${SHOTS}/card-page.png` });
});

const logPath = join(tmpdir(), `werk-e2e-project-${mainPort()}`, ".werk", "log.jsonl");
const append = (...events: object[]) =>
  appendFileSync(logPath, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
const card = (id: string, parent: string, title = id) => ({
  type: "added",
  id,
  kind: "card",
  title,
  why: "w",
  body: "",
  parent,
});
const sameDocument = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    (window as unknown as { marker: string }).marker = "same-document";
  });
const stillSameDocument = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { marker?: string }).marker);

test("a ghost shows under its parent as a new card, and the ✓ makes it real with no reload", async ({
  page,
}) => {
  await page.goto("/map/receipts");
  await sameDocument(page);
  append(card("ghosty", "receipts", "A proposed card"));
  const tile = page.locator("a.tile[data-ghost]", { hasText: "A proposed card" });
  await expect(tile).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/ghost-tile.png` });
  await tile.click();
  const hero = page.locator('[data-part="hero"]');
  await expect(hero).toHaveAttribute("data-ghost", "");
  await expect(hero.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/ghost-page.png` });
  await hero.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(hero).not.toHaveAttribute("data-ghost", "");
  await expect(hero.locator('[data-tag="proposed"]')).toHaveCount(0);
  expect(await stillSameDocument(page)).toBe("same-document");
});

test("a proposed change shows its changed words in blue and its removed words in red in the one card", async ({
  page,
}) => {
  append({
    ...card("edited", "receipts", "Receipts go out"),
    body: "Sent after payment.\n\nNo copy to support.",
  });
  append({ type: "accepted", id: "edited" });
  append({
    type: "proposed",
    id: "edited",
    title: "Receipts go out at once",
    ops: [
      { tag: "elaborated", old: "Sent after payment.", new: "Sent within a minute." },
      { tag: "removed", old: "No copy to support." },
      { tag: "new", new: "A copy goes to support." },
    ],
  });
  await page.goto("/map/edited");
  const hero = page.locator('[data-part="hero"]');
  await expect(hero).toHaveAttribute("data-pending", "edit");
  await expect(hero.locator('h1 ins[data-change="added"]')).toContainText("at once");
  await expect(hero.locator('[data-block="added"] ins')).toContainText("A copy goes to support.");
  await expect(hero.locator('[data-block="elaborated"] ins')).toContainText("within a minute");
  await expect(hero.locator('[data-block="removed"] del')).toContainText("No copy to support.");
  await expect(hero.locator("h1 del")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/proposal-marks.png` });
  append({ type: "proposal_discarded", id: "edited" });
  await expect(hero).not.toHaveAttribute("data-pending", /.+/);
});

test("a ✓ on a pending removal takes the card out of the map", async ({ page }) => {
  append(card("doomed", "receipts", "A doomed card"), { type: "accepted", id: "doomed" });
  append({ type: "removal_proposed", id: "doomed" });
  await page.goto("/map/doomed");
  const hero = page.locator('[data-part="hero"]');
  await expect(hero).toHaveAttribute("data-pending", "removal");
  await page.screenshot({ path: `${SHOTS}/pending-removal.png` });
  await hero.getByRole("button", { name: "Accept the removal" }).click();
  await expect(page).toHaveURL(/\/map\/receipts$/);
  await expect(page.getByRole("link", { name: "A doomed card" })).toHaveCount(0);
});

test("a ✕ on a card with children, answered only the card, moves the children up", async ({
  page,
}) => {
  append(card("mid", "receipts", "A middle card"), { type: "accepted", id: "mid" });
  append(card("kid", "mid", "A kid card"), { type: "accepted", id: "kid" });
  await page.goto("/map/mid");
  const hero = page.locator('[data-part="hero"]');
  await hero.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator('[data-answer="subtree"]')).toContainText("2 cards");
  await expect(page.locator('[data-answer="only"]')).toContainText("1 child");
  await page.screenshot({ path: `${SHOTS}/remove-confirm.png` });
  await page.locator('[data-answer="only"]').click();
  await expect(page).toHaveURL(/\/map\/receipts$/);
  await expect(page.getByRole("link", { name: "A kid card" })).toBeVisible();
  await expect(page.getByRole("link", { name: "A middle card" })).toHaveCount(0);
});

test("a write request without the token is refused", async ({ page, request }) => {
  await page.goto("/map/receipts");
  const refused = await request.post("/api/remove/receipts", { data: { reparent: false } });
  expect(refused.status()).toBe(403);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("receipt");
});

test("a card page with tiles keeps a long title on one line and saves a screenshot in both themes", async ({
  page,
}) => {
  const long = `A long tile title ${"that keeps going ".repeat(12)}`.slice(0, 200);
  append(card("long-tile", "receipts", long), { type: "accepted", id: "long-tile" });
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/map/receipts");
    const title = page.locator(`a.tile [title="${long}"]`);
    await expect(title).toBeVisible();
    const fits = await title.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
      clipped: el.scrollWidth > el.clientWidth,
      overflow: getComputedStyle(el).textOverflow,
    }));
    expect(fits.height).toBeLessThanOrEqual(fits.lineHeight + 1);
    expect(fits.clipped).toBe(true);
    expect(fits.overflow).toBe("ellipsis");
    const tile = await page.locator("a.tile", { hasText: "long tile title" }).boundingBox();
    expect(tile && tile.y + tile.height <= 900).toBe(true);
    await page.screenshot({ path: `${SHOTS}/card-tiles-${scheme}.png` });
  }
});

test("the view slot holds no script for the hero, the kill rows or the tiles", async ({ page }) => {
  await page.goto("/map/checkout");
  await expect(page.locator('[data-part="hero"]')).toBeVisible();
  await expect(page.locator('[data-part="kill-row"]')).toHaveCount(1);
  await expect(page.locator('[data-slot="view"] script')).toHaveCount(0);
  await expect(page.locator('[data-slot="view"] [data-icon="open"]').first()).toBeVisible();
});

test("the home and a card with a pending proposal are saved as screenshots in both themes", async ({
  page,
}) => {
  append({ ...card("shot", "receipts", "Receipts go out"), body: "Sent after payment." });
  append({ type: "accepted", id: "shot" });
  append({
    type: "proposed",
    id: "shot",
    title: "Receipts go out at once",
    ops: [{ tag: "elaborated", old: "Sent after payment.", new: "Sent within a minute." }],
  });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/map");
    await expect(page.locator('[data-view="home"]')).toBeVisible();
    await expect(page.locator('[data-root="what"] [data-part="root"]')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/home-${scheme}.png` });
    await page.goto("/map/shot");
    await expect(page.locator('[data-part="hero"]')).toHaveAttribute("data-pending", "edit");
    await expect(page.locator('[data-part="hero"] ins[data-change="added"]').first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/proposal-${scheme}.png` });
  }
});
