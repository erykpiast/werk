import { expect, test } from "@playwright/test";

test("the client page renders its React root", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "werk" })).toBeVisible();
});
