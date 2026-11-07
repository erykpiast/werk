import { expect, test } from "@playwright/test";

const SHOTS = "test-results/screens";

// The values of the surface and text roles in client/theme.css, as the browser computes them.
const LIGHT = { background: "rgb(255, 255, 255)", text: "rgb(23, 23, 23)" };
const DARK = { background: "rgb(15, 15, 16)", text: "rgb(237, 237, 238)" };

const colours = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const app = getComputedStyle(document.querySelector("#root > div") as Element);
    return {
      body: { background: body.backgroundColor, text: body.color },
      app: { background: app.backgroundColor, text: app.color },
    };
  });

test("the page takes the dark role values in the dark scheme and switches with no reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/v/map");
  await expect(page.locator('[data-view="home"]')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { marker: string }).marker = "same-document";
  });
  expect(await colours(page)).toEqual({ body: DARK, app: DARK });
  await page.screenshot({ path: `${SHOTS}/theme-dark.png` });

  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => colours(page)).toEqual({ body: LIGHT, app: LIGHT });
  expect(await page.evaluate(() => (window as unknown as { marker: string }).marker)).toBe(
    "same-document",
  );
  await page.screenshot({ path: `${SHOTS}/theme-light.png` });
});
