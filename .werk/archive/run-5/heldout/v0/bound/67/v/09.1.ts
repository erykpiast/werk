import { card, decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "a");
decided(p, "b", [{ to: "a", why: "B reads A." }]);
decided(p, "c", [{ to: "b", why: "C reads B." }]);
decided(p, "k");
run(p, ["link", "k", "b", "--type", "refines"]);
run(p, ["reopen", "a", "--why", "Charging moves to usage"]);
const b = show(p, "b");
const today = new Date().toISOString().slice(0, 10);
ok(/stale/i.test(b), `B reads stale:\n${b}`);
ok(/from #?a, invalidated/.test(b), `trace says from A, invalidated:\n${b}`);
ok(b.includes(today), `trace shows today's date ${today}:\n${b}`);
ok(b.includes("Charging moves to usage"), `trace shows the why text:\n${b}`);
ok(b.includes("B reads A."), `trace shows the reason on the link from B to A:\n${b}`);
ok(!/stale|waiting/i.test(show(p, "c").replace(/depends_on/g, "")), `C carries no mark:\n${show(p, "c")}`);
ok(!/mark:/i.test(show(p, "k")), `K carries no mark:\n${show(p, "k")}`);

card(p, "n");
run(p, ["link", "n", "a", "--type", "depends_on", "--why", "N needs A."]);
ok(!/stale/i.test(show(p, "n")), `N carries no stale mark:\n${show(p, "n")}`);
const st = werk(p, ["stale"]).all;
ok(/stale b/.test(st), `stale lists B as stale:\n${st}`);
ok(/waiting n/.test(st) && /waits on a/.test(st), `stale lists N waiting on A:\n${st}`);
const d = werk(p, ["status", "n", "decided"]);
ok(d.code !== 0 && /waits on a/.test(d.all), `deciding N fails and names A as basis (exit ${d.code}):\n${d.all}`);
done();
