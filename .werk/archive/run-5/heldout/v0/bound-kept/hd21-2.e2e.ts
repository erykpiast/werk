import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { project, removeAll, repoCopy, serve } from "./hd21-lib.ts";
import { dirname } from "node:path";

const structure = (page: Page) =>
	page.evaluate(() => {
		const walk = (el: Element, depth: number): string =>
			depth > 4 ? "" : `${el.tagName}#${el.id}[${el.getAttribute("aria-label") ?? ""}](${[...el.children].map((c) => walk(c, depth + 1)).join(",")})`;
		return ["map-pane", "chat-pane"].map((id) => walk(document.getElementById(id) as Element, 0)).join("|");
	});

test("21.2 a full reload keeps the composer draft", async ({ page }) => {
	const app = repoCopy();
	const dir = project();
	const s = await serve(app, dir, true);
	try {
		await page.goto(s.url);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("half a message");
		const before = await structure(page);
		await page.evaluate(() => {
			(window as unknown as { marker: string }).marker = "before";
		});
		// main.tsx is the entry and no module accepts its update, so Vite must reload the page.
		appendFileSync(join(app, "client", "main.tsx"), "\nexport const edited = 1;\n");
		await expect.poll(() => page.evaluate(() => (window as unknown as { marker?: string }).marker), { timeout: 30000 }).toBeUndefined();
		await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a message");
		expect(await structure(page)).toBe(before);
	} finally {
		s.stop();
		removeAll(app, dirname(dir));
	}
});
