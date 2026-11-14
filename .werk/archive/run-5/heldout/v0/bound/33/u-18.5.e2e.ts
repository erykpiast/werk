import { expect, test } from "@playwright/test";
import { need, site } from "./u-lib.ts";

test("18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const s = await site(["proj"]);
	try {
		s.card("proj", "legacy-importer", { title: "Legacy importer" });
		s.card("proj", "new-idea", { title: "New idea", ghost: true });
		s.card("proj", "host", {
			title: "Host",
			body: "Mentions #legacy-importer and #new-idea here.",
		});
		await page.goto(`${s.url}/p/proj/map/host`);
		const b = page.locator(".body");
		const link = (id: string) => b.locator(`a[data-card='${id}']`);
		await expect(
			link("legacy-importer"),
			"both mentions link at first",
		).toHaveCount(1);
		await expect(link("new-idea")).toHaveCount(1);
		expect(
			await link("legacy-importer").locator("code").count(),
			"monospace",
		).toBe(1);
		const w = (...a: string[]) =>
			need(s.werk("proj", ...a).code === 0, `werk ${a.join(" ")}`);
		w("remove", "legacy-importer");
		w("accept", "legacy-importer", "--actor", "you"); // the person confirms the removal
		w("discard", "new-idea");
		await expect
			.soft(link("legacy-importer"), "removed card: no link")
			.toHaveCount(0, { timeout: 10_000 });
		await expect
			.soft(link("new-idea"), "discarded ghost: no link")
			.toHaveCount(0, { timeout: 10_000 });
		expect
			.soft(await b.innerText(), "removed mention is plain text")
			.toContain("#legacy-importer");
		expect
			.soft(await b.innerText(), "discarded mention is plain text")
			.toContain("#new-idea");
		w("restore", "legacy-importer");
		await expect
			.soft(link("legacy-importer"), "restored card links again")
			.toHaveCount(1, { timeout: 10_000 });
		expect
			.soft(await link("legacy-importer").innerText(), "link text")
			.toBe("#legacy-importer");
		expect
			.soft(await link("legacy-importer").locator("code").count(), "monospace")
			.toBe(1);
		await expect
			.soft(link("new-idea"), "ghost stays plain text")
			.toHaveCount(0);
	} finally {
		s.cleanup();
	}
});
