import { expect, test } from "@playwright/test";

const SHOTS = "test-results/screens";

// The tests share one chat agent and one script: reply 1 ends, reply 2 streams, reply 3 ends the
// interrupted turn. They run in order.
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
