import { expect, test } from "@playwright/test";

const SHOTS = "test-results/screens";

// The tests share one chat agent and one script: reply 1 ends, reply 2 asks two questions, reply 3
// ends the interrupted turn, reply 4 streams, reply 5 ends the interrupted turn. They run in order.
test.describe.configure({ mode: "serial" });

test("the header row sits directly above the composer, in the right pane", async ({ page }) => {
  await page.goto("/v/map");
  const header = page.locator('[data-row="chat-header"]');
  const composer = page.getByRole("textbox", { name: "Message" });
  await expect(header).toBeVisible();
  const [h, c] = await Promise.all([header.boundingBox(), composer.boundingBox()]);
  expect(h && c && Math.abs(h.y + h.height - c.y) < 2).toBe(true);
  expect(await header.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe("0px");
});

test("a reply with a code fence renders in a box under its message", async ({ page }) => {
  await page.goto("/v/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Show me code");
  await composer.press("Enter");
  await expect(page.locator('[data-part="message"]')).toHaveText("Show me code");
  const box = page.locator('[data-part="reply"] .code-box');
  await expect(box).toBeVisible();
  await expect(box).toContainText("const answer = 42;");
  await expect(page.locator('[data-part="turn-end"]')).toContainText("$0.04");
  await page.screenshot({ path: `${SHOTS}/chat-reply.png` });
});

test("a question shows on two pages, an answer on one removes it from both, and a form answer shows no error", async ({
  page,
  context,
}) => {
  await page.goto("/v/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Ask me things");
  await composer.press("Enter");
  const other = await context.newPage();
  await other.goto("/v/map");

  for (const view of [page, other]) {
    const bar = view.locator('[data-part="ask-bar"]');
    await expect(bar).toContainText("curl example.com");
    await expect(bar).toContainText("A network call");
    await expect(bar.getByRole("button", { name: "Allow once" })).toBeVisible();
    await expect(bar.getByRole("button", { name: /Always allow/ })).toContainText("Bash(curl:*)");
    await expect(bar.getByRole("button", { name: "Deny" })).toBeVisible();
  }
  await page.screenshot({ path: `${SHOTS}/chat-question.png` });

  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(page.locator('[data-part="ask"][data-ask="e2e-call"]')).toHaveCount(0);
  await expect(other.locator('[data-part="ask"][data-ask="e2e-call"]')).toHaveCount(0);

  // The form is the first question now.
  const form = other.locator('[data-part="ask-form"]');
  await expect(form).toContainText("A. File");
  await expect(form).toContainText("One file");
  await form.getByLabel(/B\. Database/).check();
  await other.screenshot({ path: `${SHOTS}/chat-question-form.png` });
  await other.getByRole("button", { name: "Submit answer" }).click();
  await expect(other.locator('[data-part="ask-bar"]')).toHaveCount(0);
  await expect(page.locator('[data-part="ask-bar"]')).toHaveCount(0);
  await expect(other.locator('[data-part="error"]')).toHaveCount(0);
  // The reply that follows ends the turn, so the next test starts on a quiet agent.
  await page.getByRole("button", { name: "Interrupt" }).click();
  await expect(page.locator('[data-part="state"]')).toHaveText("idle");
  await expect(page.locator('[data-part="turn-end"]').last()).not.toContainText("error");
  await other.close();
});

test("the header shows writing with seconds and tokens while a reply streams, and interrupt ends the turn", async ({
  page,
}) => {
  await page.goto("/v/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Keep working");
  await composer.press("Enter");
  const state = page.locator('[data-part="state"]');
  await expect(state).toContainText("writing");
  await expect(state).toContainText(/\d+s/);
  await expect(state).toContainText("tokens");
  await page.screenshot({ path: `${SHOTS}/chat-streaming.png` });
  await page.getByRole("button", { name: "Interrupt" }).click();
  await expect(state).toHaveText("idle");
});

test("the header row holds the pie, the model and the effort, and an effort change survives a reload", async ({
  page,
}) => {
  await page.goto("/v/map");
  const header = page.locator('[data-row="chat-header"]');
  await expect(header.locator('[data-part="context-pie"]')).toBeVisible();
  const model = header.getByRole("combobox", { name: "Model" });
  const effort = header.getByRole("combobox", { name: "Effort" });
  await expect(model.locator("option")).toHaveText(["Sonnet + Opus advisor", "Opus"]);
  await expect(effort.locator("option")).toHaveText(["Low", "Medium", "High", "Extra high", "Max"]);
  await expect(effort).toBeEnabled();
  await effort.selectOption("max");
  await expect(effort).toHaveValue("max");
  await page.reload();
  await expect(effort).toHaveValue("max");
  await effort.selectOption("high");
  await page.screenshot({ path: `${SHOTS}/chat-header.png` });
});

test("a hash in the composer opens a menu of cards, and a choice writes the id and a space", async ({
  page,
}) => {
  await page.goto("/v/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.click();
  await composer.pressSequentially("#chec");
  const menu = page.locator('[data-part="composer-menu"]');
  await expect(menu.locator('[data-item="checkout"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/chat-menu.png` });
  await composer.press("Enter");
  await expect(composer).toHaveValue("#checkout ");
  await expect(menu).toHaveCount(0);
});
