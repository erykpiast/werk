import { make, project, pure, fail } from "./b-cov.ts";
const d = project({ "src/r.ts": pure("r") }, ["src/r.ts"]);
const r = make(d, "test-coverage");
if (r.code === 0) fail("exit 0\n" + r.out);
const l = r.out.split("\n").find((x) => x.includes("src/r.ts"));
if (!l || !/\b0(\.0)?%/.test(l)) fail("not 0%: " + r.out);
if (!l.includes("src/r.test.ts")) fail("missing test file not named: " + l);
