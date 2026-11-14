// Helpers of the browser tests of the card body: a served scratch project and a way to open a card.
import { expect, type Page } from "@playwright/test";
import { basename } from "node:path";
import { ok, project, type Project, serve, type Serve } from "./bw-lib.ts";

export type Cards = { id: string; title: string; body?: string; parent?: string }[];

/** A scratch project with real cards, served by this checkout's own command line. */
export async function served(cards: Cards): Promise<{ p: Project; s: Serve }> {
	const p = project();
	for (const c of cards) {
		ok(p, "add", c.id, "--title", c.title, ...(c.body === undefined ? [] : ["--body", c.body]), ...(c.parent ? ["--parent", c.parent] : []));
		ok(p, "accept", c.id, "--actor", "you");
	}
	const s = await serve(p.dir, { ...p.env, WERK_OPEN: "/usr/bin/true" });
	return { p, s };
}

/** The person opens the project in the browser and opens the card: a click on its title. */
export async function openCard(page: Page, p: Project, s: Serve, card: { id: string; title: string }): Promise<void> {
	await page.goto(`${s.url}/p/${encodeURIComponent(basename(p.dir))}/`);
	const entry = page.getByText(card.title, { exact: true }).first();
	await expect(entry, `the map shows the card "${card.title}" to open`).toBeVisible({ timeout: 5000 });
	await entry.click();
}
