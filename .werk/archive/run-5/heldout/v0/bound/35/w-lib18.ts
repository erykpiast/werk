import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { folder, machine, projectList, startServer } from "./w-lib15.ts";

export type Card = { id: string; title: string; body?: string; parent?: string };

/** Seeds a project folder with a map (the two top cards and the given cards) and serves it with this checkout's `werk serve`. */
export async function serveMap(cards: Card[]) {
	const dir = folder("proj18");
	mkdirSync(join(dir, ".werk"), { recursive: true });
	const ev = (e: object) => JSON.stringify(e);
	const log = join(dir, ".werk/log.jsonl");
	writeFileSync(
		log,
		[
			ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
			ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
			...cards.map((c) => ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: c.parent ?? "what" })),
		].join("\n") + "\n",
	);
	const s = await startServer(dir, machine());
	const entry = (await projectList(s.url)).find((p) => p.path === dir);
	return { url: s.url + (entry?.address ?? "/"), dir, log, stop: s.stop };
}

/** The person opens the project's page and then a card by its title on the map. */
export async function openCard(page: Page, url: string, title: string) {
	await page.goto(url);
	await page.getByText(title).first().click({ timeout: 5000 });
}
