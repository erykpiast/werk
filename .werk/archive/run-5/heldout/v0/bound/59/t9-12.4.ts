import { card, decided, show } from "./t9-d-lib.ts";
import { done, ok, project, run, werk } from "./t9-lib.ts";

const p = project();
// A decided card needs a decided parent: the cards that are decided sit under decided cards first.
decided(p, "base");
decided(p, "product");
decided(p, "login", ["--parent", "product"]);
decided(p, "holder");
card(p, "billing", ["--parent", "holder", "--status", "proto"]);
decided(p, "archive", ["--parent", "holder"]);
decided(p, "search", ["--parent", "holder"]);
run(p, ["reopen", "product", "--reason", "invalidated", "--why", "again"]);
card(p, "export", ["--parent", "product"]);
card(p, "reports", ["--parent", "product"]);
run(p, ["link", "export", "archive", "--type", "depends_on", "--why", "export reads the archive"]);
run(p, ["link", "reports", "base", "--type", "depends_on", "--why", "reports read base"]);
run(p, ["reopen", "archive", "--reason", "postponed", "--why", "later"]);
run(p, ["reopen", "search", "--reason", "rejected", "--why", "no"]);
run(p, ["move", "billing", "--parent", "product"]);
run(p, ["move", "archive", "--parent", "product"]);
run(p, ["move", "search", "--parent", "product"]);
run(p, ["reopen", "base", "--reason", "invalidated", "--why", "changed"]);

ok(/stale/i.test(show(p, "reports")), "reports is stale");
ok(/paused/i.test(show(p, "export")), `export is paused:\n${show(p, "export")}`);
ok(/postponed/i.test(show(p, "archive")), "archive is postponed");
ok(/decided/.test(show(p, "login").split("\n")[0] ?? ""), "login is decided");
const f = werk(p, ["find", "product"]);
const lines = f.out.split("\n").filter(Boolean);
const ids = lines.map((l) => l.trim().split(/\s+/)[0]);
ok(f.code === 0 && ids.join(",") === "product,billing,search", `find lists product, billing, search: ${f.out}`);
ok(lines.every((l) => /^\S+\s+(open|proto|decided)\s+\S/.test(l)), `each line shows id, status, title: ${f.out}`);
const bad = werk(p, ["find", "no-such-card"]);
ok(bad.code !== 0 && /no-such-card/.test(bad.err) && bad.out.trim() === "", `refusal names the unknown id, lists no cards: ${bad.all}`);
const ev = werk(p, ["events"]);
ok(ev.code === 0 && /"type":"reopened","id":"search"/.test(ev.out), `events shows the reopen of search: ${ev.out}`);
done();
