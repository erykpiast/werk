// Helpers for the stale-mark steps: a map of decided cards joined by links with reasons.
import { need, type Project } from "./t-lib.ts";

/** A decided card under `what`, decided by me, so it needs no option. */
export function decided(p: Project, id: string, links: { to: string; type: string; why?: string }[] = []): void {
	need(p.werk("add", id, "--title", `Title of ${id}`, "--who", "me", "--body", `Original of ${id}.`).code === 0, `add ${id}`);
	for (const l of links) {
		const a = p.werk("link", id, l.to, "--type", l.type, ...(l.why ? ["--why", l.why] : []));
		need(a.code === 0, `link ${id} ${l.type} ${l.to}: ${a.err}`);
	}
	const k = p.werk("kill", id, "--form", "revisit");
	need(k.code === 0, `kill ${id}: ${k.err}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.err}`);
	const acc = p.werk("accept", id, "--actor", "you");
	need(acc.code === 0, `accept ${id}: ${acc.err}`);
}

/** The person amends a decided card: a proposal that carries a new sentence is staged, then accepted. */
export function amend(p: Project, id: string, sentence: string): void {
	const ops = JSON.stringify([{ tag: "elaborated", old: `Original of ${id}.`, new: `Original of ${id}. ${sentence}` }]);
	const e = p.werk("propose", id, "--ops", ops, "--sentence", sentence);
	need(e.code === 0, `the amend of ${id} is proposed: ${e.err}`);
	const a = p.werk("accept", id, "--actor", "you");
	need(a.code === 0, `the person accepts the amend of ${id}: ${a.err}`);
}
