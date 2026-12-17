. "$(dirname "$0")/lib.sh"
mkdir pure
printf 'export function b(x: number): number {\n  return x + 1;\n}\n' > pure/b.ts
printf 'import { b } from "./b";\nexport function a(x: number): number {\n  return b(x) * 2;\n}\n' > pure/a.ts
printf 'pure/a.ts\npure/b.ts\n' > pure-files.txt
printf 'import { expect, test } from "bun:test";\nimport { a } from "./a";\ntest("a", () => { expect(a(1)).toBe(4); });\n' > pure/a.test.ts
