import { make, project, pure, fail } from "./b-cov.ts";
const d = project({
	"src/k.ts": pure("k"),
	"src/r.ts": pure("r").replace("export function r", "import { k } from \"./k.ts\";\nexport function r") .replace("return 0;\n}", "return k(1) + k(2) + k(3) + k(4);\n}"),
	"src/r.test.ts": `import { expect, test } from "bun:test";\nimport { r } from "./r.ts";\ntest("all", () => {\n\texpect([r(1), r(2), r(3), r(4)]).toEqual([1, 2, 3, 6]);\n});\n`,
}, ["src/k.ts", "src/r.ts"]);
const r = make(d, "test-coverage");
if (r.code === 0) fail("exit 0\n" + r.out);
const rl = r.out.split("\n").find((x) => x.includes("src/r.ts"));
if (!rl || !/100\.0%/.test(rl)) fail("r not 100%: " + r.out);
const kl = r.out.split("\n").find((x) => x.includes("src/k.ts"));
if (!kl || !/\b0(\.0)?%/.test(kl) || !kl.includes("src/k.test.ts")) fail("k line wrong: " + r.out);
