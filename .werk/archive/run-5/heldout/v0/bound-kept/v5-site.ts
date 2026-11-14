// A copy of the base project with cards, and a running server, for the browser tests.
import {
	addCards,
	appCopy,
	type Card,
	type Project,
	project,
	type Serve,
	serve,
} from "./v5-lib.ts";

export type Site = {
	p: Project;
	s: Serve;
	url: string;
	page(id?: string): string;
	stop(): void;
};

export async function site(
	cards: Card[] = [],
	prepare: (p: Project) => void = () => {},
): Promise<Site> {
	const p = project();
	addCards(p, cards);
	prepare(p);
	const app = appCopy();
	const s = await serve(p.dir, p.env, app.entry, app.plugin);
	return {
		p,
		s,
		url: s.url,
		page: (id) =>
			`${s.url}/p/${p.name}/map${id === undefined ? "" : `/${encodeURIComponent(id)}`}`,
		stop: () => s.stop(),
	};
}
