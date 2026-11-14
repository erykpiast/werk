// Group D helpers: build on bb-lib.ts, add decided cards, amend, and combined output.
import { check, finish, need, project as base, type Project, type Result } from "./bb-lib.ts";

export { check, finish, need };
export type R = Result & { all: string };
export type P = Project & {
	run(...args: string[]): R;
	card(id: string, extra?: string[]): void;
	decided(id: string, links?: { to: string; why: string }[], extra?: string[]): void;
	amend(id: string, sentence: string): void;
	all(...args: string[]): string;
};

export function project(): P {
	const b = base();
	const p = b as P;
	p.run = (...args) => {
		const r = b.werk(...args);
		return { ...r, all: r.out + r.err };
	};
	p.card = (id, extra = []) => {
		const a = p.run("add", id, "--title", `Title of ${id}`, ...extra);
		need(a.code === 0, `add ${id}: ${a.all}`);
		const c = p.run("accept", id, "--actor", "you");
		need(c.code === 0, `accept ${id}: ${c.all}`);
	};
	p.decided = (id, links = [], extra = []) => {
		p.card(id, ["--who", "me", ...extra]);
		for (const l of links) {
			const a = p.run("link", id, l.to, "--type", "depends_on", "--why", l.why);
			need(a.code === 0, `link ${id} ${l.to}: ${a.all}`);
		}
		need(p.run("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
		const s = p.run("status", id, "decided");
		need(s.code === 0, `decide ${id}: ${s.all}`);
	};
	p.amend = (id, sentence) => {
		const ops = JSON.stringify([{ tag: "new", new: sentence }]);
		const a = p.run("propose", id, "--ops", ops, "--sentence", sentence);
		need(a.code === 0, `propose amend of ${id}: ${a.all}`);
		const c = p.run("accept", id, "--actor", "you");
		need(c.code === 0, `accept amend of ${id}: ${c.all}`);
	};
	p.all = (...args) => p.run(...args).all;
	return p;
}
