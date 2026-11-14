import { expect, test } from "@playwright/test";
import { site } from "./hd-lib18.ts";

test("16.2 an unknown card address shows the not-found page", async ({ page }) => {
	const s = await site([{ id: "known", title: "Known card", body: "known body text" }]);
	try {
		const resp = await page.goto(s.cardUrl("no-such-card"));
		expect.soft(resp?.status(), "status of the unknown card address").toBe(404);
		const text = await page.locator("body").innerText();
		expect.soft(text.toLowerCase(), "the server's not-found text").toContain("not found");
		expect.soft(text, "no card title").not.toContain("Known card");
		expect.soft(text, "no card page heading for no-such-card").not.toMatch(/Title of no-such-card/);
		// a known card address must not give the same 404 page (otherwise the test proves nothing)
		const known = await fetch(`${s.url}/p/proj/api/card/known`);
		expect.soft(known.status, "the read of a known card answers 200").toBe(200);
		const unk = await fetch(`${s.url}/p/proj/api/card/no-such-card`);
		expect.soft(unk.status, "the read of the unknown card answers 404").toBe(404);
	} finally {
		s.stop();
	}
});
