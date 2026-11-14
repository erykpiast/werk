import { card, decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
// A decided card needs a decided parent, so the cards that start decided sit under decided cards first and move later.
decided(p, "base");
decided(p, "product");
decided(p, "login", [], ["--parent", "product"]);
decided(p, "holder");
card(p, "billing", ["--parent", "holder", "--status", "proto"]);
decided(p, "archive", [], ["--parent", "holder"]);
decided(p, "search", [], ["--parent", "holder"]);
run(p, ["reopen", "product", "--reason", "invalidated", "--why", "again"]);
card(p, "export", ["--parent", "product"]);
card(p, "reports", ["--parent", "product"]);
run(p, ["link", "export", "archive", "--type", "depends_on", "--why", "Export reads the archive."]);
run(p, ["link", "reports", "base", "--type", "depends_on", "--why", "Reports read base."]);
run(p, ["reopen", "archive", "--reason", "postponed", "--why", "later"]);
run(p, ["reopen", "search", "--reason", "rejected", "--why", "no"]);
run(p, ["move", "billing", "--parent", "product"]);
run(p, ["move", "archive", "--parent", "product"]);
run(p, ["move", "search", "--parent", "product"]);
run(p, ["reopen", "base", "--reason", "invalidated", "--why", "changed"]);
ok(/stale/i.test(show(p, "reports")), `reports is stale:\n${show(p, "reports")}`);
ok(/paused/i.test(show(p, "export")), `export is paused:\n${show(p, "export")}`);

const f = werk(p, ["find", "product"]);
ok(f.code === 0, `find exits 0: ${f.all}`);
const lines = f.out.split("\n").filter(Boolean);
const ids = lines.map((l) => l.trim().split(/\s+/)[0]);
ok(ids.join(",") === "product,billing,search", `find lists product, billing, search in that order: ${f.out}`);
ok(lines.every((l) => /^\S+\s+(open|proto|decided)\s+\S/.test(l)), `each line shows id, status and title: ${f.out}`);
const bad = werk(p, ["find", "no-such-card"]);
ok(bad.code !== 0 && /no-such-card/.test(bad.err) && bad.out.trim() === "", `a refusal names the unknown id and lists no cards: ${bad.all}`);
const ev = werk(p, ["events"]);
ok(ev.code === 0 && /"type":"reopened","id":"search"/.test(ev.out), `events shows the reopen of search: ${ev.all}`);
done();
