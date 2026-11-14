import { card, decided, done, ok, project, run, show } from "./lib-g4.ts";

const p = project();
// A decided card needs a decided parent, so Product is decided before its decided child.
decided(p, "base");
decided(p, "product");
decided(p, "login", [], ["--parent", "product"]);
card(p, "export", ["--parent", "product"]);
card(p, "reports", ["--parent", "product"]);
run(p, ["link", "reports", "base", "--type", "depends_on", "--why", "Reports read base."]);
run(p, ["reopen", "base", "--reason", "invalidated", "--why", "changed"]);
run(p, ["add", "ghost", "--title", "A proposed child", "--parent", "product"]);

const rollup = (t: string) => t.split("\n").filter((l) => l.startsWith("rollup:"));
const prod = show(p, "product");
const own = rollup(prod)[0] ?? "";
ok(/^rollup: 4 cards, 2 open, 2 decided; 1 stale$/.test(own), `one rollup line: 4 cards with open, decided and stale counts: ${JSON.stringify(own)}\n${prod}`);
ok(!/(^|[ ,;])0 \w+/.test(own.replace(/^rollup: /, "")), `no count of zero: ${own}`);
ok(!/proto|postponed/.test(own), `no proto or postponed count: ${own}`);
ok(!/ghost/.test(own), "the ghost is in no count");
const dec = show(p, "login").split("\n");
const at = dec.findIndex((l) => /^\s*refines -> product/.test(l));
ok(at >= 0, `login shows the refines row from product:\n${dec.join("\n")}`);
ok(at >= 0 && dec.slice(at + 1).some((l) => l.trim() === own.trim()), `a rollup line for product prints after that row:\n${dec.join("\n")}`);
ok(!/rollup/.test(show(p, "ghost")), `the ghost shows no rollup line:\n${show(p, "ghost")}`);
done();
