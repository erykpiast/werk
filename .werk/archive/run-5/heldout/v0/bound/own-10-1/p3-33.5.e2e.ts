import { expect, test } from "@playwright/test";
import { id, planned } from "./p3-board-lib.ts";
import { boot } from "./p3-lib.ts";

const LONG =
	"Import ticket files from the plan folder and skip every file that already sits on the board with the same number and the same words";

test("a long title takes two lines on the card and shows in full in the drawer", async ({
	page,
}) => {
	const s = await boot();
	try {
		s.board(planned(4, LONG), planned(5, "Short"));
		await page.goto(`${s.url}/p/${s.name}/board`);
		const title = page.locator(`[data-ticket="${id(4)}"] .ticket-title`);
		await expect(title).toBeVisible();
		const style = await title.evaluate((el) => {
			const css = getComputedStyle(el);
			const line = Number.parseFloat(css.lineHeight);
			return {
				display: css.display,
				clamp: css.webkitLineClamp,
				overflow: css.overflow,
				lines: Math.round(el.clientHeight / line),
				clipped: el.scrollHeight > el.clientHeight,
			};
		});
		// Two lines at most, cut with an ellipsis by the clamp.
		expect(style.clamp).toBe("2");
		expect(style.overflow).toBe("hidden");
		expect(style.lines).toBeLessThanOrEqual(2);
		expect(style.clipped).toBe(true);
		const tall = (await page.locator(`[data-ticket="${id(4)}"]`).boundingBox())
			?.height;
		const small = (await page.locator(`[data-ticket="${id(5)}"]`).boundingBox())
			?.height;
		expect(tall).toBe(small);
		// The full title shows on hover.
		await title.hover();
		await expect(title).toHaveAttribute("title", LONG);
		await page.locator(`[data-ticket="${id(4)}"]`).click();
		await expect(page.locator("[data-drawer-title]")).toHaveText(LONG);
		await expect(page.locator("[data-drawer-title]")).not.toContainText("…");
	} finally {
		await s.stop();
		s.remove();
	}
});
