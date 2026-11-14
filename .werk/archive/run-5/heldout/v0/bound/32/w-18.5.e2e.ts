import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await serveMap([
		{ id: "legacy-importer", title: "Legacy card" },
		{ id: "new-idea", title: "Idea card" },
		{ id: "c1", title: "Mention card", body: "uses `legacy-importer` and `new-idea`" },
	]);
	try {
		const must = (args: string[]) => {
			const r = s.werk(args);
			expect(r.code, `werk ${args.join(" ")}: ${r.out}`).toBe(0);
		};
		// The card legacy-importer is real; new-idea stays a ghost.
		must(["accept", "legacy-importer"]);
		await openCard(page, s.url, "Mention card");
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toHaveCount(1, { timeout: 3000 });
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(1);
		must(["remove", "legacy-importer"]);
		must(["discard", "new-idea"]);
		await openCard(page, s.url, "Mention card");
		await expect(page.getByText("legacy-importer").first()).toBeVisible();
		await expect(page.getByRole("link", { name: /legacy-importer/ })).toHaveCount(0);
		await expect(page.getByRole("link", { name: /new-idea/ })).toHaveCount(0);
		must(["restore", "legacy-importer"]);
		await openCard(page, s.url, "Mention card");
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toHaveCount(1);
		await expect(page.getByRole("link", { name: /new-idea/ })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
