import { expect, type Page, test } from "@playwright/test";
import { controlViolations, dragBorder, expectPrinciples, textFitViolations } from "./principles";

const SHOTS = "test-results/screens";
const LONG = "long-card-id-number-2-that-is-far-longer-than-a-person-would-type-in-a-chat";

const schemes = ["light", "dark"] as const;
const panes = [
  { name: "left at its minimum", drag: -2000, pane: "left", min: 480 },
  { name: "chat at its minimum", drag: 2000, pane: "right", min: 320 },
] as const;
const views = [
  { name: "the home", path: "/map" },
  { name: "a card page", path: `/map/${LONG}` },
  {
    name: "the deepest card",
    path: `/map/long-card-id-number-4-that-is-far-longer-than-a-person-would-type-in-a-chat`,
  },
];

const width = (page: Page, pane: "left" | "right") =>
  page.evaluate(
    (name) => (document.querySelector(`[data-pane="${name}"]`) as HTMLElement).offsetWidth,
    pane,
  );

for (const scheme of schemes) {
  for (const at of panes) {
    for (const view of views) {
      test(`${view.name} passes the text and control checks with ${at.name}, in the ${scheme} theme`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1400, height: 800 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(view.path);
        await expect(page.locator('[data-slot="view"]')).toBeVisible();
        await dragBorder(page, at.drag);
        expect(await width(page, at.pane)).toBe(at.min);
        await expectPrinciples(page);
        await page.screenshot({
          path: `${SHOTS}/principles-${view.name.replace(/ /g, "-")}-${at.pane}-${scheme}.png`,
        });
      });
    }
  }
}

test("the text check fails on a fixed-width box with a long word, and names the element", async ({
  page,
}) => {
  await page.setContent(
    `<div data-part="narrow-box" style="width:80px;overflow:visible">${"x".repeat(60)}</div>`,
  );
  const found = await textFitViolations(page);
  expect(found).toHaveLength(1);
  expect(found[0]).toContain("narrow-box");
  expect(found[0]).toContain("wider than its box");
});

test("the control check fails when an element covers the effort selector at 320 pixels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await dragBorder(page, 2000);
  expect(await width(page, "right")).toBe(320);
  expect(await controlViolations(page)).toEqual([]);
  await page.evaluate(() => {
    const effort = document.querySelector('[role="combobox"][aria-label="Effort"]') as HTMLElement;
    const r = effort.getBoundingClientRect();
    const cover = document.createElement("div");
    cover.setAttribute("data-part", "test-cover");
    cover.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:9999`;
    document.body.append(cover);
  });
  const found = await controlViolations(page);
  expect(found.some((line) => line.includes("Effort") && line.includes("test-cover"))).toBe(true);
});

test("a draft in the composer stays across a scheme switch, and the page background changes", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("a draft that must stay");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(background).not.toBe(light);
  await expect(composer).toHaveValue("a draft that must stay");
  await page.screenshot({ path: `${SHOTS}/principles-theme-draft-dark.png` });
});

test("a drag stops at both minimums, and a reload keeps the chat width", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await dragBorder(page, 2000);
  expect(await width(page, "right")).toBe(320);
  await dragBorder(page, -2000);
  expect(await width(page, "left")).toBe(480);
  const kept = await width(page, "right");
  await page.reload();
  await expect(page.locator('[data-pane="right"]')).toBeVisible();
  expect(await width(page, "right")).toBe(kept);
});
