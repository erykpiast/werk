import { check, finish, need, project } from "./bb-E-lib.ts";

const p = project();
// Product is decided first so that a decided child can stand under it.
p.decided("Product");
p.decided("Done", ["--parent", "Product"]);
p.decided("Core"); // the card that the stale child depends on
p.card("Open1", ["--parent", "Product"]);
p.card("Stale1", ["--parent", "Product"]);
need(p.run("link", "Stale1", "Core", "--type", "depends_on", "--why", "needs core").code === 0, "link");
need(p.run("reopen", "Core", "--reason", "invalidated", "--why", "changed").code === 0, "reopen Core");
need(p.run("add", "Ghost1", "--title", "Proposed child", "--parent", "Product").code === 0, "ghost");

const lineOf = (out: string) => out.split("\n").filter((l) => l.startsWith("rollup:"));
const st = p.run("show", "Stale1").all;
need(/mark: stale/.test(st), `Stale1 is not stale: ${st}`);

let r = p.run("show", "Product");
check(r.code === 0, `show Product: ${r.all}`);
const rollups = lineOf(r.out);
const own = rollups.filter((l) => /\b4 cards\b/.test(l));
check(own.length === 1, `expected one rollup line with the count of Product and its three children (4 cards), got: ${JSON.stringify(rollups)}`);
const head = lineOf(r.out)[0] ?? "";
check(/\b4 cards\b/.test(head), `first rollup line is not for Product: ${head}`);
check(/\b\d+ open\b/.test(head) && /\b\d+ decided\b/.test(head) && /\b\d+ stale\b/.test(head), `line misses open, decided or stale count: ${head}`);
check(/\b2 open\b/.test(head) && /\b2 decided\b/.test(head) && /\b1 stale\b/.test(head), `unexpected counts (want 2 open, 2 decided, 1 stale): ${head}`);
for (const l of rollups) {
	check(!/(^|[ ,;:])0 (cards?|open|proto|decided|postponed|stale|unchallenged)\b/.test(l), `a zero count is shown: ${l}`);
}
check(!/proto|postponed/.test(head), `proto or postponed count shown: ${head}`);

// the decided child: an incoming refines row from Product, then a rollup line for Product after it
r = p.run("show", "Done");
const lines = r.out.split("\n");
const at = lines.findIndex((l) => /refines/.test(l) && /Product/.test(l));
check(at >= 0, `no refines row naming Product on Done:\n${r.out}`);
const next = at >= 0 ? (lines[at + 1] ?? "") : "";
check(/^\s+rollup:/.test(next) && /\b4 cards\b/.test(next), `no rollup line for Product after the refines row; next line is ${JSON.stringify(next)}`);
check(/refines <-/.test(lines[at] ?? ""), `the refines row is not incoming ("<-"): ${lines[at]}`);

// the ghost
r = p.run("show", "Ghost1");
check(r.code === 0, `show ghost: ${r.all}`);
check(lineOf(r.out).length === 0, `ghost shows a rollup line: ${lineOf(r.out)}`);
finish();
