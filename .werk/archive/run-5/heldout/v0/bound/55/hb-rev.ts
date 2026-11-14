// Helpers for the review-mark steps: decided cards with a basis, and today's date as the product writes it.
import { need, type Project } from "./hb-lib.ts";

export const today = () => new Date().toISOString().slice(0, 10);

/** A real card decided by me, with a revisit criterion and a reason on each basis link. */
export function decided(p: Project, id: string, ...basis: string[]): void {
	need(p.werk("add", id, "--title", `Title of ${id}`, "--who", "me").code === 0, `add ${id}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	for (const b of basis) {
		const l = p.werk("link", id, b, "--type", "depends_on", "--why", `${id} takes ${b}`);
		need(l.code === 0, `link ${id} -> ${b}: ${l.err}`);
	}
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill criterion of ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.err}`);
}

/** The amend of a decided card: a proposal that the person accepts. The operation is v0/10's. */
export function amend(p: Project, id: string, body: string): { ok: boolean; why: string } {
	const e = p.werk("edit", id, "--body", body);
	if (e.code !== 0) return { ok: false, why: `edit on a decided card: ${e.err}${e.out}` };
	const a = p.werk("accept", id, "--actor", "you");
	if (a.code !== 0) return { ok: false, why: `accept of the amend: ${a.err}${a.out}` };
	return { ok: true, why: "" };
}
