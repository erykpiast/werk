// 02.1: every listed pure file is at or above 90%.
import { all, check, coverProject, finish, fullTest, make, pure } from "./bb-A-lib.ts";

const files: Record<string, string> = {};
const list: string[] = [];
for (const n of ["bbpa", "bbpb", "bbpc"]) {
	files[`src/bbcov/${n}.ts`] = pure(n);
	files[`src/bbcov/${n}.test.ts`] = fullTest(n);
	list.push(`src/bbcov/${n}.ts`);
}
const d = coverProject(files, list);
const r = make(d, ["test-coverage"], undefined, 600000);
const t = all(r);
check(r.code === 0, `make test-coverage exited ${r.code}: ${t}`);
for (const f of list) {
	const line = t.split("\n").filter((l) => l.includes(f));
	check(line.length === 1, `expected one line for ${f}, got ${line.length}: ${t}`);
	const m = line[0]?.match(/(\d+(?:\.\d+)?)%/);
	check(m && Number(m[1]) >= 90, `line for ${f} shows no coverage of 90% or more: ${line[0]}`);
}
for (const m of t.matchAll(/(\d+(?:\.\d+)?)%/g)) check(Number(m[1]) >= 90, `a line shows ${m[0]} under 90%`);
finish();
