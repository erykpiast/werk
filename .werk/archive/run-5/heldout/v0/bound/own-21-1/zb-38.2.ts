import { acceptWithFake, check, finish, need, project, proposeBody, records, script, setup, until } from "./zb-lib38.ts";
const p = project();
setup(p);
proposeBody(p);
const sc = script(p);
const a = acceptWithFake(p, "Q", sc);
need(a.code === 0, `accept: ${a.all}`);
need(await until(() => records(sc).some((r) => r.kind === "message")), `a reviewer started: ${JSON.stringify(records(sc))}`);
const all = records(sc);
check(all.filter((r) => r.kind === "launch").length === 1, "one reviewer agent starts");
const prompt = JSON.stringify(all.find((r) => r.kind === "message"));
check(prompt.includes("#D"), `the prompt names D: ${prompt}`);
// The fake agent has no step that runs a command, so it cannot confirm D; the stale mark stays.
await Bun.sleep(1000);
const d = p.show("D");
check(!/stale/i.test(d), `D shows no stale mark once the reviewer ends: ${d}`);
finish();
