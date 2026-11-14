import { must, type Proj, project, run, werk } from "./lib.ts";

export { done, ok, type Proj, project, run, werk } from "./lib.ts";

/** Adds a card as a ghost and has the person accept it. */
export function card(p: Proj, id: string, extra: string[] = []) {
	run(p, ["add", id, "--title", `Title of ${id}`, "--why", "because", "--body", `Body of ${id}`, ...extra]);
	run(p, ["accept", id, "--actor", "you"]);
}
/** A real card decided by me with a revisit criterion. */
export function decided(p: Proj, id: string, links: { to: string; why: string }[] = [], extra: string[] = []) {
	card(p, id, ["--who", "me", ...extra]);
	for (const l of links) run(p, ["link", id, l.to, "--type", "depends_on", "--why", l.why]);
	run(p, ["kill", id, "--form", "revisit"]);
	run(p, ["status", id, "decided"]);
}
export const show = (p: Proj, id?: string) => werk(p, id ? ["show", id] : ["show"]).all;

/** The person amends a decided card: an agent proposes a sentence, the person accepts. */
export function amend(p: Proj, id: string, sentence: string) {
	run(p, ["propose", id, "--ops", JSON.stringify([{ tag: "kept", old: `Body of ${id}` }, { tag: "new", new: sentence }]), "--sentence", sentence]);
	run(p, ["accept", id, "--actor", "you"]);
}
export { must };
