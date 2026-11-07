import { expect, type Page, test } from "@playwright/test";

const SHOTS = "test-results/screens";

// A paste of one file, built in the page so the browser's own paste path runs.
async function paste(
  page: Page,
  file: { name: string; type: string; text?: string; bytes?: number[]; size?: number },
) {
  await page.getByRole("textbox", { name: "Message" }).focus();
  await page.evaluate((f) => {
    const data = new DataTransfer();
    const body: BlobPart[] = f.text !== undefined ? [f.text] : [new Uint8Array(f.bytes ?? [])];
    if (f.size !== undefined) body.push(new Uint8Array(f.size));
    data.items.add(new File(body, f.name, { type: f.type }));
    const box = document.querySelector('[data-part="composer"]') as HTMLElement;
    box.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, file);
}

// A 1x1 PNG.
const PNG = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0, 5, 0xfe, 2, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

test("a pasted PNG shows a token and a chip that finishes uploading", async ({ page }) => {
  await page.goto("/v/map");
  await paste(page, { name: "shot.png", type: "image/png", bytes: PNG });
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("[Image #1]");
  const chip = page.locator('[data-part="chip"]');
  await expect(chip).toHaveCount(1);
  await expect(chip).toHaveAttribute("data-status", "done");
  await page.screenshot({ path: `${SHOTS}/image-chip.png` });
});

test("a text file renamed to .png is refused with its reason on the chip", async ({ page }) => {
  await page.goto("/v/map");
  await paste(page, { name: "notes.png", type: "image/png", text: "just words" });
  await expect(page.locator('[data-part="chip-reason"]')).toContainText("not a PNG");
});

test("a 21 MB image is refused before the upload", async ({ page }) => {
  await page.goto("/v/map");
  let uploads = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/chat/image")) uploads++;
  });
  await paste(page, { name: "big.png", type: "image/png", bytes: PNG, size: 21 * 1024 * 1024 });
  await expect(page.locator('[data-part="chip-reason"]')).toContainText("20 MB");
  expect(uploads).toBe(0);
});

test("removing chip 1 of two renumbers the second token to Image #1", async ({ page }) => {
  await page.goto("/v/map");
  await paste(page, { name: "a.png", type: "image/png", bytes: PNG });
  await paste(page, { name: "b.png", type: "image/png", bytes: PNG });
  const composer = page.getByRole("textbox", { name: "Message" });
  await expect(composer).toHaveValue("[Image #1][Image #2]");
  await page.getByRole("button", { name: "Remove Image #1" }).click();
  await expect(composer).toHaveValue("[Image #1]");
  await expect(page.locator('[data-part="chip"]')).toHaveCount(1);
});
