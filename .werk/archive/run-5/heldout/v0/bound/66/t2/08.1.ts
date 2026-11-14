import { check, finish, isDecided, project, run } from "./lib-C.ts";
const p = project();
// The base map has the decided root `what`.
run(p, "add", "c", "--title", "We charge per seat", "--body", "Body of c", "--parent", "what");
const r = p.werk("status", "c", "decided");
const text = r.err + r.out;
check(r.code === 1, `status exits 1, got ${r.code}: ${text}`);
const entries = [...text.matchAll(/^\s+(\w+) MISSING:.*\n\s+fix: (.*)$/gm)];
check(entries.map((m) => m[1]).join(",") === "who,option,kill", `refusal lists who, option, kill in order; got ${entries.map((m) => m[1]).join(",")}:\n${text}`);
check(!/basis MISSING/.test(text), `refusal does not list basis:\n${text}`);
check(entries.length > 0 && entries.every((m) => /\bc\b/.test(m[2] ?? "") && !/<id>/.test(m[2] ?? "")), `each fix shows the card id:\n${text}`);
check(!isDecided(p, "c"), "c is not decided yet");
// The three printed fix commands.
run(p, "edit", "c", "--who", "you");
run(p, "add", "c:opt0", "--kind", "option", "--title", "Per usage", "--why_not", "unpredictable");
run(p, "link", "c:opt0", "c", "--type", "alternative_to");
run(p, "kill", "c", "--form", "revisit");
const r2 = p.werk("status", "c", "decided");
check(r2.code === 0, `second status exits 0: ${r2.err}${r2.out}`);
check(isDecided(p, "c"), `show shows decided:\n${p.show("c")}`);
finish();
