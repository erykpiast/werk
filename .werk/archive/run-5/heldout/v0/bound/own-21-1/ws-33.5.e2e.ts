import { expect, test } from "@playwright/test";
import { planned, site } from "./ws-lib.ts";

const LONG = "Import ticket files from the plan folder and skip every file that already sits on the board with the same number and the same words, then report";

test("33.5 a long title takes two lines on the card and shows in full in the drawer", async ({ page }) => {
	expect(LONG.length).toBeGreaterThan(120);
	const s = await site([]);
	try {
		s.board(planned("app/03", "Short"), planned("app/04", LONG));
		await page.goto(s.boardUrl());
		const title = page.locator('[data-ticket="app/04"] .ticket-title');
		const st = await title.evaluate((el) => {
			const css = getComputedStyle(el);
			const line = Number.parseFloat(css.lineHeight) || Number.parseFloat(css.fontSize) * 1.4;
			return { clamp: css.webkitLineClamp, overflow: css.overflow, clipped: el.scrollHeight > el.clientHeight, lines: Math.round(el.clientHeight / line) };
		});
		expect(st.clamp, "two lines").toBe("2");
		expect(st.overflow).toBe("hidden");
		expect(st.clipped, "the second line is cut with an ellipsis").toBe(true);
		expect(st.lines).toBeLessThanOrEqual(2);
		const tall = (await page.locator('[data-ticket="app/04"]').boundingBox())?.height;
		const small = (await page.locator('[data-ticket="app/03"]').boundingBox())?.height;
		expect(tall, "same size as a short card").toBe(small);
		await title.hover();
		await expect(title, "the full title shows on hover").toHaveAttribute("title", LONG);
		await page.locator('[data-ticket="app/04"]').click();
		const head = page.locator("[data-drawer-title]");
		await expect(head).toHaveText(LONG);
		expect(await head.innerText()).not.toContain("…");
	} finally {
		s.stop();
	}
});
