import { expect, test } from "@playwright/test";
import { boot, reply, type Site } from "./hm-lib.ts";

let site: Site;
test.afterEach(async () => {
	await site?.stop();
});

test("30.2 the hash menu lists card ids and a choice inserts the id", async ({ page }) => {
	site = await boot([reply("Hi.")], (werk) => {
		werk("add", "map-log", "--title", "Map log");
		werk("add", "map-ghost", "--title", "Map ghost");
		werk("accept", "map-log", "--actor", "you");
		werk("accept", "map-ghost", "--actor", "you");
	});
	await page.goto(`${site.url}/p/${site.name}/`);
	const chat = page.getByLabel("Chat");
	const box = chat.getByLabel("Message");
	await box.pressSequentially("#map");
	await expect(chat.getByRole("listbox")).toBeVisible();
	const items = await chat.getByRole("option").allTextContents();
	expect(items.some((t) => t.includes("#map-log")), JSON.stringify(items)).toBe(true);
	expect(items.some((t) => t.includes("#map-ghost")), JSON.stringify(items)).toBe(true);
	await box.press("Enter");
	const v = await box.inputValue();
	expect(v).toMatch(/^#map-(log|ghost) $/);
	await box.fill("");
	await box.pressSequentially("#");
	await expect(chat.getByRole("listbox")).toHaveCount(0);
	await box.fill("");
	await box.pressSequentially("#map");
	await expect(chat.getByRole("listbox")).toBeVisible();
	await box.press("Escape");
	await expect(chat.getByRole("listbox")).toHaveCount(0);
	await expect(box).toHaveValue("#map");
});
