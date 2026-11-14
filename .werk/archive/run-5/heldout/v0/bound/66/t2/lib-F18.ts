import { type Card, newHome, Proj, serve } from "./lib-F.ts";

/** A project with the given real cards (ids added in order) and a running server. */
export async function site(cards: Card[]) {
	const p = new Proj(newHome());
	for (const c of cards) p.card(c);
	const s = await serve(p);
	return { p, s, url: (id: string) => p.cardUrl(s.url, id) };
}
