// Helpers of the group C tests (steps 08 to 11).
import { type Proj, run, werk } from "./t9-lib.ts";

/** The status words in the first line of `werk show <id>`, e.g. "proposed (ghost, decided)". */
export const header = (p: Proj, id: string): string => werk(p, ["show", id]).out.split("\n").find((l) => l.startsWith("card ")) ?? "";
export const isDecided = (p: Proj, id: string): boolean => /decided/.test(header(p, id));
export const shown = (p: Proj, id: string): string => werk(p, ["show", id]).all;

/** A decided card under `what` that needs nothing but the person's word. */
export function decidedCard(p: Proj, id: string, parent?: string, extra: string[] = []): void {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", `Why ${id}`, "--body", `Body of ${id}`, "--who", "me", ...(parent ? ["--parent", parent] : []), ...extra]);
	run(p, ["kill", id, "--form", "revisit"]);
	run(p, ["status", id, "decided"]);
	run(p, ["accept", id, "--actor", "you"]);
}
/** A real open card. */
export function realCard(p: Proj, id: string, parent?: string, extra: string[] = []): void {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", `Why ${id}`, "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
	run(p, ["accept", id, "--actor", "you"]);
}

/** A decided card with links: `links` are [to, type, why]. Its facts are met by who=me and a revisit kill. */
export function decidedWith(p: Proj, id: string, links: [string, string, string?][] = []): void {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", `Why ${id}`, "--body", `Body of ${id}`, "--who", "me"]);
	for (const [to, type, why] of links) run(p, ["link", id, to, "--type", type, ...(why ? ["--why", why] : [])]);
	run(p, ["kill", id, "--form", "revisit"]);
	run(p, ["accept", id, "--actor", "you"]);
	run(p, ["status", id, "decided"]);
}
/** The person amends a decided card with one new sentence and accepts it. */
export function amend(p: Proj, id: string, sentence: string): void {
	run(p, ["propose", id, "--ops", JSON.stringify([{ tag: "kept", old: `Body of ${id}` }, { tag: "new", new: sentence }]), "--sentence", sentence]);
	run(p, ["accept", id, "--actor", "you"]);
}
