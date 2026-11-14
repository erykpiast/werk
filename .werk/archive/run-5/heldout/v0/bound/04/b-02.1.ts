import { make, project, pure, fullTest, fail } from "./b-cov.ts";
const d = project({
	"src/a.ts": pure("a"), "src/a.test.ts": fullTest("a"),
	"src/b.ts": pure("b"), "src/b.test.ts": fullTest("b"),
}, ["src/a.ts", "src/b.ts"]);
const r = make(d, "test-coverage");
if (r.code !== 0) fail("exit " + r.code + r.out);
for (const f of ["src/a.ts", "src/b.ts"]) {
	if (!new RegExp(`\\d+(\\.\\d+)?%\\s+${f}`).test(r.out)) fail("no line for " + f + "\n" + r.out);
}
for (const m of r.out.matchAll(/(\d+(?:\.\d+)?)%/g)) if (Number(m[1]) < 90) fail("under 90: " + r.out);
