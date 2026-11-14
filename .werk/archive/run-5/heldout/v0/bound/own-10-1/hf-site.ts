// Browser-test helper: a copy of the base project with cards, and this checkout's `werk serve`.
import { addCards, type Card, type Project, project, projectName, type Serve, serve } from "./hf-lib.ts";

export type Site = { p: Project; s: Serve; name: string; url: string; cardUrl(id: string): string; stop(): void };

export async function site(cards: Card[], name = "proj"): Promise<Site> {
	const p = project(name);
	addCards(p, cards);
	const s = await serve(p.dir, p.env);
	const n = projectName(p.dir);
	return { p, s, name: n, url: `${s.url}/p/${encodeURIComponent(n)}/`, cardUrl: (id) => `${s.url}/p/${encodeURIComponent(n)}/card/${encodeURIComponent(id)}`, stop: s.stop };
}
