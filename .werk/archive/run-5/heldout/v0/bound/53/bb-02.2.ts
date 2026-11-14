// 02.2: a pure file under 90% fails the gate; the other files still show their coverage.
import { all, check, coverProject, finish, fullTest, make, partTest, pure } from "./bb-A-lib.ts";

const files = {
	"src/bbcov/bbpa.ts": pure("bbpa"),
	"src/bbcov/bbpa.test.ts": partTest("bbpa"), // runs only the last line
	"src/bbcov/bbpb.ts": pure("bbpb"),
	"src/bbcov/bbpb.test.ts": fullTest("bbpb"),
};
const d = coverProject(files, ["src/bbcov/bbpa.ts", "src/bbcov/bbpb.ts"]);
const r = make(d, ["test-coverage"], undefined, 600000);
const t = all(r);
const lineOf = (f: string) => t.split("\n").find((l) => l.includes(f)) ?? "";
const pa = lineOf("bbpa.ts");
const pb = lineOf("bbpb.ts");
const pct = Number(pa.match(/(\d+(?:\.\d+)?)%/)?.[1]);
check(pa !== "" && pct < 90 && pct > 0, `no line for bbpa.ts with a coverage under 90%: ${t}`);
console.error(`bbpa line: ${pa}`);
check(/(\d+(?:\.\d+)?)%/.test(pb) && Number(pb.match(/(\d+(?:\.\d+)?)%/)?.[1]) === 100, `bbpb.ts line does not show its own coverage (100%): ${pb}`);
check(r.code !== 0, `make test-coverage exited ${r.code}, not non-zero`);
finish();
