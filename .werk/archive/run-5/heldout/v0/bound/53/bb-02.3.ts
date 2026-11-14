// 02.3: a pure file with no own test file fails at 0% and names the missing test file.
import { all, check, coverProject, finish, fullTest, make, pure } from "./bb-A-lib.ts";

const files = {
	"src/bbcov/bbpr.ts": pure("bbpr"),
	"src/bbcov/bbpr.test.ts": fullTest("bbpr"),
	"src/bbcov/bbpq.ts": pure("bbpq"),
	"src/bbcov/bbpq.test.ts": fullTest("bbpq"),
};
const d = coverProject(files, ["src/bbcov/bbpr.ts", "src/bbcov/bbpq.ts"]);
const sh = Bun.spawnSync(["rm", `${d}/src/bbcov/bbpr.test.ts`]);
check(sh.exitCode === 0, "could not delete the test file");
const r = make(d, ["test-coverage"], undefined, 600000);
const t = all(r);
const line = t.split("\n").find((l) => l.includes("bbpr.ts")) ?? "";
check(/\b0(\.0)?%/.test(line), `line for bbpr.ts does not show 0%: ${line || t}`);
check(line.includes("bbpr.test.ts"), `line for bbpr.ts does not name the missing test file: ${line}`);
check(r.code !== 0, `make test-coverage exited ${r.code}, not non-zero`);
finish();
