import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { addVerb, baseProject, check, cleanup, copyOfCheckout, finish, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(null);
const proj = baseProject();
addVerb(co, "cards.ts", `registerVerb({ name: "cards", summary: "Show the cards of the map", run(call) { console.log("MAP=" + call.map); console.log(readFileSync(call.map, "utf8")); return 0; } });`);
const { appendFileSync, realpathSync } = await import("node:fs");
appendFileSync(join(proj, ".werk/log.jsonl"), '{"id":"rootcard"}\n');
const deep = join(proj, "src/deep");
mkdirSync(deep, { recursive: true });
const r = run(co, deep, ["cards"]);
check(r.code === 0, `exit 0: ${r.code} ${r.all}`);
check(r.out.includes(`MAP=${join(realpathSync(proj), ".werk/log.jsonl")}`) || r.out.includes(`MAP=${join(proj, ".werk/log.jsonl")}`), `root map used: ${r.out}`);
check(r.out.includes("rootcard"), `shows root cards: ${r.out}`);
// also the product's own show verb, from the same subfolder
const s = run(co, deep, ["show"]);
check(s.code === 0, `real show from src/deep exit 0: ${s.code} ${s.all}`);
cleanup(co, proj + "/..");
finish();
