import { card, decided, show } from "./t9-d-lib.ts";
import { done, ok, project, run, werk } from "./t9-lib.ts";

const p = project();
decided(p, "base");
decided(p, "product");
decided(p, "login", ["--parent", "product"]);
card(p, "export", ["--parent", "product"]);
card(p, "reports", ["--parent", "product"]);
run(p, ["link", "reports", "base", "--type", "depends_on", "--why", "reports read base"]);
run(p, ["reopen", "base", "--reason", "invalidated", "--why", "changed"]);
run(p, ["add", "ghost", "--title", "A proposed child", "--parent", "product"]);

const rollup = (t: string) => t.split("\n").filter((l) => /rollup/i.test(l));
const prod = show(p, "product");
const own = rollup(prod)[0] ?? "";
ok(rollup(prod).length >= 1, `show product has a rollup line:\n${prod}`);
ok(/\b4 cards\b/.test(own), `rollup counts 4 cards: ${own}`);
ok(/\d+ open/.test(own) && /\d+ decided/.test(own) && /\d+ stale/.test(own), `open, decided and stale counts: ${own}`);
ok(!/(^|[^\d])0 \w+/.test(own), `no count of zero: ${own}`);
ok(!/proto|postponed/.test(own), `no proto or postponed count: ${own}`);
const dec = show(p, "login").split("\n");
const at = dec.findIndex((l) => /refines/.test(l) && /product/.test(l));
ok(at >= 0, `show login has the refines row from product:\n${dec.join("\n")}`);
ok(at >= 0 && dec.slice(at + 1).some((l) => l.trim() === own.trim()), `rollup line prints after the refines row`);
ok(!rollup(show(p, "ghost")).length, "show of the ghost has no rollup line");
done();
