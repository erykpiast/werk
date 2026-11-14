import { done, ok, bareProject, werk } from "./lib.ts";
import { existsSync, readFileSync } from "node:fs";

const p = bareProject();
ok(!existsSync(p.log), "no map at the start");
const init = werk(p, ["init"]);
ok(init.code === 0, `init exits 0: ${init.all}`);
const what = werk(p, ["show"]);
ok(what.code === 0 && /card what\s+\[decided\]/.test(what.out), `show prints what decided: ${what.all}`);
const how = werk(p, ["show", "how"]);
ok(how.code === 0 && /card how\s+\[decided\]/.test(how.out), `show how prints how decided: ${how.all}`);
const ids = readFileSync(p.log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id);
ok(JSON.stringify(ids) === JSON.stringify(["what", "how"]), `log holds only what and how: ${ids}`);
const s = werk(p, ["search"]);
const rows = s.out.split("\n").filter((l) => l.trim());
ok(rows.length === 2 && /what/.test(rows[0] ?? "") && /how/.test(rows[1] ?? ""), `search lists only the two cards: ${s.all}`);
ok(!/\[proposed|\[open/.test(what.out + how.out), "no other card is shown");
done();
