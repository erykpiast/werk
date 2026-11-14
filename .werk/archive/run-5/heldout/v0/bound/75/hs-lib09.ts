import { need, type Project } from "./hs-lib.ts";

/** The person amends a decided card: an agent proposes new words with a sentence, the person accepts. */
export function amend(p: Project, id: string, sentence: string): void {
	const ops = JSON.stringify([{ tag: "new", new: sentence }]);
	const a = p.werk("propose", id, "--ops", ops, "--sentence", sentence);
	need(a.code === 0, `propose the amend of ${id}: ${a.all}`);
	const b = p.werk("accept", id, "--actor", "you");
	need(b.code === 0, `accept the amend of ${id}: ${b.all}`);
}
