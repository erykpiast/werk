import { check, finish, project } from "./lib-B.ts";

const p = project({ init: false });
const i = p.werk("init");
check(i.code === 0, `init exits 0: ${i.out}${i.err}`);
const w = p.werk("show");
check(w.code === 0 && w.out.startsWith("card what  [decided]"), `show: what is decided: ${w.out}${w.err}`);
const h = p.werk("show", "how");
check(h.code === 0 && h.out.startsWith("card how  [decided]"), `show how: how is decided: ${h.out}${h.err}`);
const ev = p.map().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const ids = ev.map((e) => e.id);
check(ev.length === 2 && ids.join() === "what,how", `the map holds only what and how: ${ids}`);
check(!/\bparent:|refines|links:/.test(w.out + h.out), `no other card is shown with the two: ${w.out} ${h.out}`);
finish();
