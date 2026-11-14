import { done, ok } from "./t9-lib.ts";
import { put, sh } from "./t9-a-lib.ts";
import { gateCopy, pureSource, testSource } from "./t9-b-lib.ts";

const d = gateCopy(["src/cov/a.ts", "src/cov/b.ts"]);
put(d, "src/cov/a.ts", pureSource(10));
put(d, "src/cov/a.test.ts", testSource("a", 10));
put(d, "src/cov/b.ts", pureSource(10, "g"));
put(d, "src/cov/b.test.ts", testSource("b", 10, "g"));
const r = sh(["make", "test-coverage"], d);
for (const f of ["a", "b"]) {
	const m = r.out.match(new RegExp(`(\\d+(?:\\.\\d+)?)%\\s+src/cov/${f}\\.ts`));
	ok(m !== null, `a line for src/cov/${f}.ts with its coverage:\n${r.out}`);
	ok(m !== null && Number(m[1]) >= 90, `src/cov/${f}.ts is at or above 90%: ${m?.[0]}`);
}
for (const m of r.out.matchAll(/(\d+(?:\.\d+)?)%\s+\S+/g)) ok(Number(m[1]) >= 90, `no line under 90%: ${m[0]}`);
ok(r.code === 0, `exit 0, got ${r.code}:\n${r.out}`);
done();
