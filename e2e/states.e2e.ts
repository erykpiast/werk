// One screenshot of each state of each screen, in both themes. See #how-ui-states.
// The map view and the chat pane have an empty, a loading, a failed and a running state, and the
// not-found page. The tests pass on structure; the screenshots are evidence.
import { expect, type Page, test } from "@playwright/test";
import { emptyPort } from "./ports";

const SHOTS = "test-results/screens";
const EMPTY_PROJECT = `http://127.0.0.1:${emptyPort()}`;

/** Keeps one screenshot of the page in each theme. */
async function shoot(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${SHOTS}/state-${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("in a new project, the how column of the home says what to do next", async ({ page }) => {
  await page.goto(`${EMPTY_PROJECT}/map`);
  const how = page.locator('[data-root="how"]');
  await expect(how.getByRole("heading")).toBeVisible();
  await expect(how.locator('[data-part="empty-children"]')).toContainText("Ask the agent");
  await shoot(page, "map-empty");
});

test("with the card read held back, the view shows a placeholder in the shape of the card page", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/card/checkout", async (route) => {
    await held;
    return route.continue();
  });
  await page.goto("/map/checkout");
  const loading = page.locator('[data-view="loading"]');
  await expect(loading).toBeVisible();
  await expect(loading.locator('[data-part="skeleton-hero"]')).toBeVisible();
  await expect(loading.locator('[data-part="skeleton-tiles"]')).toBeVisible();
  await shoot(page, "map-loading");
  release?.();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Checkout retries");
  await expect(loading).toHaveCount(0);
});

test("an unknown id shows the not-found page", async ({ page }) => {
  await page.goto("/map/no-such-card");
  await expect(page.getByRole("heading", { name: "Card not found" })).toBeVisible();
  await shoot(page, "map-not-found");
});

test("with the live channel broken the page shows the failed state, and the next connect redraws the card", async ({
  page,
}) => {
  await page.route("**/api/live", (route) => route.abort());
  await page.goto("/map/checkout");
  const offline = page.locator('[data-part="offline"]');
  await expect(offline).toContainText("reconnects on its own");
  await shoot(page, "map-failed");
  await page.unroute("**/api/live");
  await expect(offline).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Checkout retries");
});

test("a new conversation shows the chat empty state", async ({ page }) => {
  await page.goto(`${EMPTY_PROJECT}/map`);
  const empty = page.locator('[data-part="chat-empty"]');
  await expect(empty).toContainText("A message goes to the agent");
  await shoot(page, "chat-empty");
});

test("a send without the token puts the words back in the composer with the error", async ({
  page,
}) => {
  await page.goto(`${EMPTY_PROJECT}/map`);
  // The request leaves the page with no token.
  await page.route("**/api/chat/send", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-werk-token": "" } }),
  );
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("hello agent");
  await composer.press("Enter");
  await expect(page.locator('[data-part="error"]')).toBeVisible();
  await expect(composer).toHaveValue("hello agent");
  await expect(page.locator('[data-part="message"]')).toHaveCount(0);
  await shoot(page, "chat-refused");
});

test("a dead agent shows the whole error in the pane", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    return route.fulfill({
      response,
      json: {
        ...body,
        dead: "claude: not logged in\nRun claude login in the shell of the server.",
      },
    });
  });
  await page.goto(`${EMPTY_PROJECT}/map`);
  const dead = page.locator('[data-part="dead-error"]');
  await expect(dead).toContainText("The agent exited");
  await expect(dead).toContainText("not logged in");
  await shoot(page, "chat-dead");
});
