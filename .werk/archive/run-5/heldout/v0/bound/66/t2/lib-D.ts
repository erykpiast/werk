// Group D helpers: wraps lib.ts project() with card/decided/titled helpers and a combined-output field.
import { check, finish, need, project as baseProject } from "./lib.ts";

export { check, finish, need };
export type R = { code: number; out: string; err: string; all: string };

export function project() {
	const b = baseProject();
	const werk = (...a: string[]): R => {
		const r = b.werk(...a);
		return { ...r, all: r.out + r.err };
	};
	const p = {
		dir: b.dir,
		mapLog: b.mapLog,
		werk,
		show: (id: string) => werk("show", id).all,
		card(id: string, extra: string[] = []) {
			need(werk("add", id, "--title", `Title of ${id}`, ...extra).code === 0, `add ${id}`);
			const r = werk("accept", id, "--actor", "you");
			need(r.code === 0, `accept ${id}: ${r.all}`);
		},
		decided(id: string, links: { to: string; why: string }[] = [], extra: string[] = []) {
			p.card(id, ["--who", "me", ...extra]);
			for (const l of links) {
				const a = werk("link", id, l.to, "--type", "depends_on", "--why", l.why);
				need(a.code === 0, `link ${id} ${l.to}: ${a.all}`);
			}
			need(werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
			const s = werk("status", id, "decided");
			need(s.code === 0, `decide ${id}: ${s.all}`);
		},
	};
	return p;
}
export type Project = ReturnType<typeof project>;

export function titled(p: Project, id: string, title: string, extra: string[] = [], decide = false): void {
	need(p.werk("add", id, "--title", title, ...(decide ? ["--who", "me"] : []), ...extra).code === 0, `add ${id}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	if (!decide) return;
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.all}`);
}
