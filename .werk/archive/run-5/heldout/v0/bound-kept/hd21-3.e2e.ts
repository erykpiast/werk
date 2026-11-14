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

test("21.3 an edit applied in place keeps the draft and the page", async ({ page }) => {
	const app = repoCopy();
	const dir = project();
	const s = await serve(app, dir, true);
	try {
		await page.goto(s.url);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("still typing");
		await page.evaluate(() => {
			(window as unknown as { marker: string }).marker = "before";
		});
		const file = join(app, "client", "composer.tsx");
		writeFileSync(file, readFileSync(file, "utf8").replace("Write a message", "Edited placeholder"));
		await expect(page.getByRole("textbox", { name: "Message" })).toHaveAttribute("placeholder", "Edited placeholder", { timeout: 30000 });
		expect(await page.evaluate(() => (window as unknown as { marker?: string }).marker), "no reload").toBe("before");
		await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("still typing");
	} finally {
		s.stop();
		removeAll(app, dirname(dir));
	}
});
