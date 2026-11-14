// Helpers for the body-change steps: decided cards with a body, a kill criterion and a basis.
import { need, type Project } from "./t-lib.ts";

/** A decided card under `what`, with a body, who decides set to me and a kill criterion. */
export function decidedCard(p: Project, id: string, body: string, basis: string[] = [], opts: { kill?: boolean } = {}): void {
	need(p.werk("add", id, "--title", `Title of ${id}`, "--who", "me", "--body", body).code === 0, `add ${id}`);
	for (const b of basis) need(p.werk("link", id, b, "--type", "depends_on", "--why", `${id} takes ${b}`).code === 0, `link ${id} ${b}`);
	if (opts.kill !== false) need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.err}`);
	const a = p.werk("accept", id, "--actor", "you");
	need(a.code === 0, `accept ${id}: ${a.err}`);
}
