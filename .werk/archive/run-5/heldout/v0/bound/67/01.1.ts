import { check, run, scratch } from "./lib.ts";
const d = scratch();
const h = run(["make"], d);
check(h.code === 0, "make exits 0: " + h.out);
for (const t of ["test", "coverage", "typecheck", "lint", "e2e", "check", "fix", "dev", "build"]) {
	check(new RegExp(`^\\s*${t}\\s+\\S`, "m").test(h.out), `help lists target ${t}\n${h.out}`);
}
const dev = run(["make", "dev"], d);
check(/no server exists yet/i.test(dev.out), "dev says no server: " + dev.out);
