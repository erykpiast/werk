import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { cliCopy, runCli } from "./t9-lib04.ts";
import { done, ok, project, run } from "./t9-lib.ts";

const d = cliCopy(true);
copyFileSync(join(d, "src/cli/werk.ts"), join(d, "src/cli/tool.ts"));
const p = project();
run(p, ["add", "g", "--title", "Ghost g", "--why", "w", "--body", "b"]);
const a = runCli(d, p.dir, ["accept", "g"], "src/cli/tool.ts");
ok(a.code === 1, `accept without actor exits 1, got ${a.code}`);
ok(/only the person/i.test(a.all), `states only the person may run it: ${a.all}`);
ok(/werk accept/.test(a.all) && !/tool/.test(a.all), `next-step command starts with werk, not the file name: ${a.all}`);
const b = runCli(d, p.dir, ["accept", "g", "--actor", "you"], "src/cli/tool.ts");
ok(b.code === 0, `accept as the person exits 0, got ${b.code}: ${b.all}`);
const c = runCli(d, p.dir, ["show", "--bogus"], "src/cli/tool.ts");
ok(/Usage: werk show/.test(c.all) && !/tool/.test(c.all), `usage starts with werk: ${c.all}`);
done();
