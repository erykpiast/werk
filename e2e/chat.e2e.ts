import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { mainPort } from "./ports";
import { dragBorder, expectPrinciples } from "./principles";

const SHOTS = "test-results/screens";
const PROJECT = join(tmpdir(), `werk-e2e-project-${mainPort()}`);
const LAUNCHES = join(tmpdir(), `werk-e2e-script-${mainPort()}`, "script.json.launches.jsonl");

/** The turn pulse turns into a stop icon under the pointer, and a click on it ends the turn. */
async function stopTurn(page: Page) {
  const pulse = page.locator('[data-part="pulse"]');
  await pulse.hover();
  await expect(pulse.locator('[data-part="stop-icon"]')).toBeVisible();
  await pulse.click();
  await expect(page.locator('[data-part="state"]')).toHaveText("idle");
}

/** Narrows the chat pane to its minimum width. */
async function narrow(page: Page) {
  await page.locator('[data-pane="right"]').evaluate((el) => {
    el.style.width = "320px";
    el.style.flexShrink = "0";
  });
}

/** Every control lies whole inside the pane, and the element at its centre is itself or its child. */
async function expectWhole(page: Page, controls: Locator[]) {
  const pane = await page.locator('[data-pane="right"]').boundingBox();
  expect(pane?.width).toBeLessThanOrEqual(321);
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(
      box && pane && box.x >= pane.x - 0.5 && box.x + box.width <= pane.x + pane.width + 0.5,
    ).toBe(true);
    const covered = await control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !(top && (el === top || el.contains(top)));
    });
    expect(covered).toBe(false);
  }
}

// The tests share one chat agent and one script: reply 1 ends, reply 2 asks two questions, reply 3
// ends the interrupted turn, reply 4 streams, reply 5 ends the interrupted turn. They run in order.
test.describe.configure({ mode: "serial" });

test("the header row sits directly above the composer, in the right pane", async ({ page }) => {
  await page.goto("/map");
  const header = page.locator('[data-row="chat-header"]');
  const composer = page.getByRole("textbox", { name: "Message" });
  await expect(header).toBeVisible();
  const [h, c] = await Promise.all([header.boundingBox(), composer.boundingBox()]);
  expect(h && c && Math.abs(h.y + h.height - c.y) < 2).toBe(true);
  expect(await header.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe("0px");
});

test("a reply with a code fence renders in a box under its message", async ({ page }) => {
  await page.goto("/map");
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
  await page.goto("/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Ask me things");
  await composer.press("Enter");
  const other = await context.newPage();
  await other.goto("/map");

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
  await stopTurn(page);
  await expect(page.locator('[data-part="turn-end"]').last()).not.toContainText("error");
  await other.close();
});

test("the header shows writing with seconds and tokens while a reply streams, and the dot stops the turn", async ({
  page,
}) => {
  await page.goto("/map");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Keep working");
  await composer.press("Enter");
  const state = page.locator('[data-part="state"]');
  await expect(state).toContainText("writing");
  await expect(state).toContainText(/\d+s/);
  await expect(state).toContainText("tokens");
  await expect(page.getByRole("button", { name: "Interrupt" })).toHaveCount(0);
  const header = page.locator('[data-row="chat-header"]');
  const pulse = page.locator('[data-part="pulse"]');
  await expect(pulse).toHaveAttribute("data-mode", "pulse");
  await page.mouse.move(0, 0);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await header.screenshot({ path: `${SHOTS}/chat-header-running-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: `${SHOTS}/chat-streaming.png` });
  await pulse.hover();
  await expect(pulse).toHaveAttribute("data-mode", "stop");
  await header.screenshot({ path: `${SHOTS}/chat-header-stop.png` });
  await pulse.click();
  await expect(state).toHaveText("idle");
  // With no turn running, the dot is still and a hover changes nothing.
  await expect(pulse).toHaveAttribute("data-mode", "still");
  await pulse.hover();
  await expect(pulse).toHaveAttribute("data-mode", "still");
  await expect(page.locator('[data-part="stop-icon"]')).toHaveCount(0);
});

// The principle checks of #how-ui-text-fits and #how-ui-controls-whole, with the chat pane in each
// state it passes through, at its minimum width and in both themes.
async function expectPrinciplesInBothThemes(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectPrinciples(page);
    await page.screenshot({ path: `${SHOTS}/principles-chat-${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("a running turn passes the text and control checks with the chat pane at 320 pixels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await dragBorder(page, 2000);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Keep working ".repeat(20));
  await composer.press("Enter");
  await expect(page.locator('[data-part="state"]')).toContainText("writing");
  await expectPrinciplesInBothThemes(page, "running");
  await stopTurn(page);
});

test("an open question passes the text and control checks with the chat pane at 320 pixels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await dragBorder(page, 2000);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Ask me things");
  await composer.press("Enter");
  await expect(page.locator('[data-part="ask-bar"]')).toContainText("curl example.com");
  await expectPrinciplesInBothThemes(page, "question");
  await page.getByRole("button", { name: "Allow once" }).click();
  const form = page.locator('[data-part="ask-form"]');
  await expect(form).toContainText("One file");
  await expectPrinciplesInBothThemes(page, "question-form");
  await form.getByLabel(/A\. File/).check();
  await page.getByRole("button", { name: "Submit answer" }).click();
  await stopTurn(page);
});

test("a dead agent passes the text and control checks with the chat pane at 320 pixels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/map");
  await dragBorder(page, 2000);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Crash now");
  await composer.press("Enter");
  await expect(page.locator('[data-part="dead"]')).toBeVisible();
  await expectPrinciplesInBothThemes(page, "dead");
});

test("the header row holds the pie, the model and the effort, and an effort change survives a reload", async ({
  page,
}) => {
  await page.goto("/map");
  const header = page.locator('[data-row="chat-header"]');
  await expect(header.locator('[data-part="context-pie"]')).toBeVisible();
  const model = header.getByRole("combobox", { name: "Model" });
  const effort = header.getByRole("combobox", { name: "Effort" });
  await expect(model).toBeEnabled();
  await expect(effort).toBeEnabled();
  await model.click();
  await expect(page.getByRole("option")).toHaveText(["Sonnet + Opus advisor", "Opus"]);
  await page.keyboard.press("Escape");
  await effort.click();
  await expect(page.getByRole("option")).toHaveText(["Low", "Medium", "High", "Extra high", "Max"]);
  await page.getByRole("option", { name: "Max" }).click();
  await expect(effort).toHaveAttribute("data-value", "max");
  await page.reload();
  await expect(effort).toHaveAttribute("data-value", "max");
  await effort.click();
  await page.getByRole("option", { name: "High", exact: true }).click();
  await expect(effort).toHaveAttribute("data-value", "high");
  await page.screenshot({ path: `${SHOTS}/chat-header.png` });
});

test("choosing Opus restarts the agent with the Opus id", async ({ page }) => {
  await page.goto("/map");
  const model = page.locator('[data-row="chat-header"]').getByRole("combobox", { name: "Model" });
  await model.click();
  await page.getByRole("option", { name: "Opus", exact: true }).click();
  await expect(model).toHaveAttribute("data-value", "opus");
  await expect
    .poll(() => {
      const launches = readFileSync(LAUNCHES, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as { type: string; role: string; args: string[] })
        .filter((record) => record.type === "launch" && record.role === "chat");
      return launches.at(-1)?.args.join(" ") ?? "";
    })
    .toContain("claude-opus-5-5");
});

for (const scheme of ["light", "dark"] as const) {
  test(`at 320 pixels the header controls lie whole inside the chat pane, in the ${scheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/map");
    await narrow(page);
    const header = page.locator('[data-row="chat-header"]');
    await expectWhole(page, [
      header.getByRole("combobox", { name: "Model" }),
      header.getByRole("combobox", { name: "Effort" }),
      header.locator('[data-part="context-pie"]'),
      header.locator('[data-part="state"]'),
      page.getByRole("textbox", { name: "Message" }),
    ]);
    await header.screenshot({ path: `${SHOTS}/chat-header-320-${scheme}.png` });
  });
}

test("a turn state longer than the row stays on one line and ends in an ellipsis", async ({
  page,
}) => {
  await page.goto("/map");
  await narrow(page);
  const state = page.locator('[data-part="state"]');
  const fits = await state.evaluate((el) => {
    el.textContent = "running a tool · 3s · 123456 tokens ".repeat(8);
    const style = getComputedStyle(el);
    const row = el.closest('[data-row="chat-header"]') as HTMLElement;
    return {
      ellipsis: style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap",
      clipped: el.scrollWidth > el.clientWidth,
      oneLine: el.getBoundingClientRect().height < 24,
      inside: el.getBoundingClientRect().right <= row.getBoundingClientRect().right,
      title: el.getAttribute("title"),
    };
  });
  expect(fits).toMatchObject({ ellipsis: true, clipped: true, oneLine: true, inside: true });
  expect(fits.title).toBe("idle");
});

test("a reload after Clear context shows an empty chat, and the chat log on disk keeps the old lines", async ({
  page,
}) => {
  await page.goto("/map");
  await expect(page.locator('[data-part="message"]').first()).toBeVisible();
  const logPath = readdirSync(join(PROJECT, ".werk"), { recursive: true, encoding: "utf8" }).find(
    (name) => name.endsWith("chat.jsonl"),
  );
  expect(logPath).toBeDefined();
  const before = readFileSync(join(PROJECT, ".werk", logPath as string), "utf8");
  expect(before).toContain("Show me code");
  await page.locator('[data-part="context-pie"]').click();
  await page.getByRole("button", { name: "Clear context" }).click();
  await expect(page.locator('[data-part="message"]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-row="chat-header"]')).toBeVisible();
  await expect(page.locator('[data-part="message"]')).toHaveCount(0);
  await expect(page.locator('[data-part="reply"]')).toHaveCount(0);
  const after = readFileSync(join(PROJECT, ".werk", logPath as string), "utf8");
  expect(after.startsWith(before)).toBe(true);
});

test("a hash in the composer opens a menu of cards, and a choice writes the id and a space", async ({
  page,
}) => {
  await page.goto("/map");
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
