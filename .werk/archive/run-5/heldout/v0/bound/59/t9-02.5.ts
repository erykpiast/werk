import { done, ok } from "./t9-lib.ts";
import { put, sh } from "./t9-a-lib.ts";
import { gateCopy, pureSource, testSource } from "./t9-b-lib.ts";

const d = gateCopy(["src/cov/types.ts", "src/cov/b.ts"]);
put(d, "src/cov/types.ts", "export type Shape = { sides: number };\n");
put(d, "src/cov/b.ts", pureSource(10, "g"));
put(d, "src/cov/b.test.ts", testSource("b", 10, "g"));
let r = sh(["make", "test-coverage"], d);
const line = r.out.split("\n").find((l) => l.includes("src/cov/types.ts")) ?? "";
ok(/ok/.test(line) && !/FAIL/.test(line), `the type-only file passes: ${line}`);
ok(r.code === 0, `exit 0, got ${r.code}:\n${r.out}`);

// The project of this scenario holds only its own tests, so the plain run is about its files alone.
Bun.spawnSync(["find", ".", "-name", "*.test.ts", "-not", "-path", "./node_modules/*", "-not", "-path", "./src/cov/*", "-delete"], { cwd: d });
// Now a listed file is under 90%; the plain test target skips the gate.
put(d, "src/cov/b.test.ts", testSource("b", 1, "g"));
r = sh(["make", "test"], d);
ok(r.code === 0, `make test passes: ${r.out.slice(-800)}`);
ok(!/\d+\.\d%\s+src\/cov/.test(r.out) && !/missing own test|FAIL\s+\d/.test(r.out), `no coverage line in make test output: ${r.out.slice(-800)}`);
done();
