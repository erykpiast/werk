import { expect, test } from "@playwright/test";
import { serveMap, werk } from "./w-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const m = await serveMap(
		[["legacy-importer", "Old."], ["note", "Mentions `#legacy-importer` and `#new-idea`."]],
		[["new-idea", "Maybe."]],
	);
	try {
		const link = (id: string) => page.locator("a code, code a").filter({ hasText: `#${id}` });
		await m.open(page, "note");
		await expect(link("legacy-importer")).toBeVisible();
		await expect(link("new-idea")).toBeVisible();
		// remove (v0/11) and discard (v0/07) are operations of the command line.
		werk(m.dir, ["remove", "legacy-importer", "--actor", "you"]);
		werk(m.dir, ["discard", "new-idea", "--actor", "you"]);
		await m.open(page, "note");
		await expect(link("legacy-importer")).toHaveCount(0);
		await expect(link("new-idea")).toHaveCount(0);
		werk(m.dir, ["restore", "legacy-importer", "--actor", "you"]);
		await m.open(page, "note");
		await expect(link("legacy-importer")).toBeVisible();
		await expect(link("new-idea")).toHaveCount(0);
	} finally { m.stop(); }
});
