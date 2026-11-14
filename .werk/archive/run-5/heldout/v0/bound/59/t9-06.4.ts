import { done, ok, project, werk } from "./t9-lib.ts";
import { decide, ghost, real, show } from "./t9-libB.ts";

const p = project();
ghost(p, "g", "what");
decide(p, "d");
real(p, "pp");
const g = werk(p, ["retitle", "g", "New title"]);
ok(
	g.code === 1 && /discard/.test(g.all) && /propose/.test(g.all),
	`ghost retitle refused with discard and propose again: ${g.code} ${g.all}`,
);
const d = werk(p, ["retitle", "d", "New title"]);
ok(
	d.code === 1 && /proposal/.test(d.all),
	`decided retitle refused and names propose: ${d.code} ${d.all}`,
);
const t = werk(p, ["retitle", "pp", "Seats are counted each month"]);
ok(t.code === 0, `open retitle succeeds: ${t.all}`);
ok(
	show(p, "pp").includes("Seats are counted each month"),
	"show prints the new title",
);
const both = werk(p, ["edit", "pp", "--body", "New body", "--who", "you"]);
ok(
	both.code === 1 && /one call writes one event/.test(both.all),
	`body with who refused: ${both.code} ${both.all}`,
);
ok(
	show(p, "pp").includes("Body of pp") && !show(p, "pp").includes("New body"),
	"show still prints the old body",
);
const body = werk(p, ["edit", "pp", "--body", "New body"]);
ok(body.code === 0, `body only succeeds: ${body.all}`);
ok(show(p, "pp").includes("New body"), "show prints the new body");
done();
