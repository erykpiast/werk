import { make, project, pure, fullTest, partTest, fail } from "./b-cov.ts";
// pure() has 7 lines of executable code in a test-run: x=4 runs 5 of them -> compute percent below
const d = project({
	"src/a.ts": pure("a"), "src/a.test.ts": partTest("a"),
	"src/b.ts": pure("b"), "src/b.test.ts": fullTest("b"),
}, ["src/a.ts", "src/b.ts"]);
const r = make(d, "test-coverage");
if (r.code === 0) fail("exit 0 expected non-zero\n" + r.out);
const a = r.out.split("\n").find((l) => l.includes("src/a.ts"));
if (!a || !/\b(\d+(\.\d+)?)%/.test(a) || Number(/(\d+(?:\.\d+)?)%/.exec(a)![1]) >= 90) fail("a line not under 90: " + r.out);
console.log("a line:", a);
const b = r.out.split("\n").find((l) => l.includes("src/b.ts"));
if (!b || !/100\.0%/.test(b)) fail("b line not 100%: " + r.out);
