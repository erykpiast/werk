// Command-line steps of v0/06, v0/11 and v0/17 on a copy of the base project.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { check, run, werkRun, work } from "./b_common";

const scenario = process.argv[2] as string;
const w = (...args: string[]) => werkRun(undefined, work, ...args);
const ok = (...args: string[]): string => {
  const r = w(...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const log = () =>
  readFileSync(`${work}/.werk/log.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
const card = (id: string, parent = "what") => {
  ok("add", id, "--title", `Card ${id}`, "--why", `Why of ${id}.`, "--parent", parent);
  ok("accept", id, "--actor", "you");
};
function decide(id: string, title: string) {
  ok("who", id, "me");
  ok("add", `${id}:opt0`, "--kind", "option", "--title", title, "--why_not", "Projects vary in size too much");
  ok("link", `${id}:opt0`, id, "--type", "alternative_to");
  ok("accept", `${id}:opt0`, "--actor", "you");
  ok("kill", id, "--form", "manual", "--text", "a test");
  ok("status", id, "decided");
}
/** Puts a conversation of the person's words in the chat folder, as the server's chat log writes it. */
function conversation(name: string, text: string) {
  mkdirSync(`${work}/.werk/chat`, { recursive: true });
  appendFileSync(
    `${work}/.werk/chat/${name}.jsonl`,
    `${JSON.stringify({ speaker: "person", at: "2026-01-01T00:00:00.000Z", session: "s1", kind: "spoken", text })}\n`,
  );
}

await run(async () => {
  if (scenario === "06.4") {
    card("x");
    ok("add", "g", "--title", "Ghost G", "--why", "w", "--parent", "x");
    card("y", "x");
    const m1 = w("move", "y", "--parent", "g");
    check(m1.code !== 0, `the move under a ghost was allowed: ${m1.out}`);
    check(/real card[^\n]*under a ghost/i.test(m1.out + m1.err), `message: ${m1.out}${m1.err}`);
    check(/under: #x\b/.test(ok("show", "y")), "y is not under x after the refused move");
    const m2 = w("move", "x", "--parent", "y");
    check(m2.code !== 0, `the loop move was allowed: ${m2.out}`);
    check(/loop/i.test(m2.out + m2.err), `message: ${m2.out}${m2.err}`);
    check(/under: #what\b/.test(ok("show", "x")), "x moved after the refused move");
    const h = w("add", "h", "--title", "Ghost H", "--why", "w", "--parent", "g");
    check(h.code === 0, `adding a ghost under a ghost: ${h.out}${h.err}`);
    check(/under: #g\b/.test(ok("show", "h")), "h is not under g");
    ok("add", "z", "--title", "Card Z", "--why", "w");
    check(/under: #what\b/.test(ok("show", "z")), "z is not under what");
  } else if (scenario === "06.5") {
    card("b");
    ok("add", "a", "--title", "Ghost A", "--why", "w");
    const shownGhost = ok("show", "a");
    check(/proposed/.test(shownGhost), "a is not a ghost");
    ok("link", "a", "b", "--type", "depends_on", "--why", "a needs b to be true");
    const shown = ok("show", "a");
    const at = shown.indexOf("depends_on #b");
    check(at >= 0, `the link is not printed: ${shown}`);
    const line = shown.slice(at).split("\n");
    check(/held/.test(line[0] ?? ""), `the link is not marked held: ${line[0]}`);
    check(shown.slice(at).includes("a needs b to be true"), `reason not printed: ${shown}`);
    ok("unlink", "a", "b", "--type", "depends_on");
    check(!/depends_on #b/.test(ok("show", "a")), "the link is still listed after unlink");
    const events = log();
    check(events.some((e) => e.type === "linked" && e.from === "a" && e.to === "b" && e.link === "depends_on"), "log lacks the link event");
    check(events.some((e) => e.type === "unlinked" && e.from === "a" && e.to === "b" && e.link === "depends_on"), "log lacks the unlink event");
  } else if (scenario === "11.4") {
    conversation("c1", "Seats are what the buyer counts");
    ok("add", "C", "--title", "Card C", "--why", "w", "--parent", "what");
    ok("add", "D", "--title", "Card D", "--why", "w", "--parent", "what");
    ok("quote", "C", "c1", "Seats are what the buyer counts");
    ok("add", "T", "--kind", "source", "--title", "Source T", "--url", "http://example.com/t", "--finding", "T says");
    ok("add", "S", "--kind", "source", "--title", "Source S", "--url", "http://example.com/s", "--finding", "S says");
    ok("link", "C", "T", "--type", "supported_by");
    ok("link", "C", "S", "--type", "supported_by");
    ok("link", "D", "S", "--type", "supported_by");
    check(/proposed/.test(ok("show", "C:ex0")), "C:ex0 is not a ghost excerpt");
    let before = log().length;
    ok("discard", "C");
    for (const id of ["C", "C:ex0", "T"]) check(w("show", id).code !== 0, `${id} is still in the map`);
    const afterDiscard = log().slice(before);
    check(
      JSON.stringify(afterDiscard.map((e) => e.type).sort()) === JSON.stringify(["discarded", "discarded", "discarded"]) &&
        JSON.stringify(afterDiscard.map((e) => e.id).sort()) === JSON.stringify(["C", "C:ex0", "T"]),
      `discard events: ${JSON.stringify(afterDiscard)}`,
    );
    const s = ok("show", "S");
    check(/proposed/.test(s) && /supported_by #D/.test(s), `S is not a ghost cited by D: ${s}`);
    before = log().length;
    ok("accept", "D", "--actor", "you");
    const d = ok("show", "D");
    check(!/status: proposed/.test(d), "D is still a ghost");
    check(!/status: proposed/.test(ok("show", "S")), "S is still a ghost");
    check(/Ev\n\s+S\b[^\n]*Source S/.test(d) && !/S \(proposed\)/.test(d), `D does not show S as proof: ${d}`);
    const afterAccept = log().slice(before);
    check(
      JSON.stringify(afterAccept.map((e) => `${e.type}:${e.id}`).sort()) === JSON.stringify(["accepted:D", "accepted:S"]),
      `accept events: ${JSON.stringify(afterAccept)}`,
    );
  } else if (scenario === "17.3") {
    const plain = ok("show", "what");
    check(!/^Say$/m.test(plain), "a card with no excerpts prints a Say section");
    conversation("c1", "Seats are what the buyer counts");
    ok("add", "price", "--title", "We charge per seat", "--why", "Why of price.", "--parent", "what");
    ok("accept", "price", "--actor", "you");
    ok("add", "price:src0", "--kind", "source", "--title", "Pricing study", "--url", "http://example.com/p", "--finding", "Buyers count seats.");
    ok("link", "price", "price:src0", "--type", "supported_by");
    ok("accept", "price:src0", "--actor", "you");
    ok("quote", "price", "c1", "Seats are what the buyer counts");
    ok("accept", "price:ex0", "--actor", "you");
    decide("price", "We charge per project");
    const shown = ok("show", "price");
    check(/status: decided/.test(shown), `price is not decided: ${shown}`);
    const iLinks = shown.indexOf("links:");
    const iOpt = shown.search(/^Options$/m);
    const iSay = shown.search(/^Say$/m);
    const iEv = shown.search(/^Ev$/m);
    check(iLinks >= 0 && iOpt > iLinks, `Options does not follow the links: ${shown}`);
    check(shown.includes("We charge per project") && shown.includes("why not: Projects vary in size too much"), `Options content: ${shown}`);
    check(iSay > iOpt, `no Say section after Options: ${shown}`);
    const say = shown.slice(iSay, iEv > iSay ? iEv : undefined);
    check(say.includes('"Seats are what the buyer counts"'), `Say words: ${say}`);
    check(/\n\s+price:ex0\s+(person|you): "/.test(say), `Say speaker: ${say}`);
    check(iEv > iSay, `no Ev section after Say: ${shown}`);
    const ev = shown.slice(iEv);
    check(ev.includes("Pricing study") && ev.includes("finding: Buyers count seats."), `Ev content: ${ev}`);
  } else throw new Error(`unknown scenario ${scenario}`);
});
