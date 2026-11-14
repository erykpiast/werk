import { check, decided, finish, need, ok, project } from "./bw-lib.ts";

const p = project();
decided(p, "a");
decided(p, "d");
decided(p, "b", "a");
decided(p, "c", "b", "d");
// An amend of a decided card is a proposal; the person's accept makes it the new words.
const amend = p.werk("amend", "b", "--body", "A new sentence for b");
need(amend.code === 0, `I amend b (the amend operation): ${amend.err}${amend.out}`);
ok(p, "accept", "b", "--actor", "you");
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A new sentence for b"), `c reads stale, trace "amended", with the new sentence:\n${c}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, "the short confirm is refused");
check(/c -> d: c takes d/.test(r.err), `the refusal names the link c to d with its reason: ${r.err}`);
const cmd = r.err.split("\n").find((l) => /werk rederive c --confirm/.test(l));
check(!!cmd && /\bb\b/.test(cmd) && /\bd\b/.test(cmd), `the refusal prints the full command: ${r.err}`);
if (cmd) {
	const args = cmd.trim().replace(/^.*?werk /, "").split(/\s+/);
	check(p.werk(...args).code === 0, `the printed command runs: ${cmd}`);
}
check(!/stale/i.test(p.show("c").split("\n").filter((l) => /^mark/.test(l)).join()), "c has no stale mark");
const s = p.werk("stale");
check(/nothing is marked/.test(s.out), `stale says nothing is marked:\n${s.out}`);
finish();
