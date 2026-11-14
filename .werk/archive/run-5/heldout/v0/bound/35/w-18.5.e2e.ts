import { expect, test } from "@playwright/test";
import { check, werk } from "./w-lib.ts";
import { openCard, serveMap } from "./w-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await serveMap([
		{ id: "legacy-importer", title: "Legacy card" },
		{ id: "new-idea", title: "Idea card" },
		{ id: "c1", title: "Mention card", body: "uses #legacy-importer and #new-idea" },
	]);
	try {
		await openCard(page, s.url, "Mention card");
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "#new-idea" })).toBeVisible();
		// The person accepts the card to remove and removes it; the ghost is discarded. The operations are called accept, remove, discard and restore.
		for (const args of [["accept", "legacy-importer"], ["remove", "legacy-importer"], ["discard", "new-idea"]]) {
			const r = werk(s.dir, args, { WERK_LOG: `${s.dir}/.werk/log.jsonl` });
			check(r.code === 0, `werk ${args.join(" ")} exits 0: ${r.out.split("\n")[0]}`);
		}
		await page.reload();
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toHaveCount(0);
		await expect(page.getByText("#new-idea")).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
		const back = werk(s.dir, ["restore", "legacy-importer"]);
		check(back.code === 0, "werk restore exits 0: " + back.out.split("\n")[0]);
		await page.reload();
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
