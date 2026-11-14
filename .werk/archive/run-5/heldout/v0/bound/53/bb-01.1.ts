// 01.1: `make` lists every target; `make dev` says no server exists yet and starts none.
import { all, bunShim, calls, check, copyCheckout, finish, make } from "./bb-A-lib.ts";

const d = copyCheckout();
const shim = bunShim(); // logs every call, then runs the real Bun
const help = make(d, [], shim.bin, 60000);
const text = all(help);
check(help.code === 0, `make exited ${help.code}: ${text}`);
const lines = text.split("\n").filter((l) => l.trim());
const want: [string, RegExp][] = [
	["unit tests", /^\s*test\s+\S.*\S/],
	["tests with coverage", /^\s*test-coverage\s+\S.*\S/],
	["typecheck", /^\s*typecheck\s+\S.*\S/],
	["lint", /^\s*lint\s+\S.*\S/],
	["end to end", /^\s*e2e\s+\S.*\S/],
	["all checks", /^\s*check\s+\S.*\S/],
	["fix", /^\s*fix\s+\S.*\S/],
	["dev", /^\s*dev\s+\S.*\S/],
];
for (const [name, re] of want)
	check(lines.some((l) => re.test(l)), `help has no one-line entry for ${name}: ${text}`);

// `make dev`: bounded run; a server would keep running until the timeout.
const dev = make(d, ["dev"], shim.bin, 15000);
const devText = all(dev);
Bun.spawnSync(["pkill", "-f", `${d}/src/cli/werk.ts`]); // clean up a server a failing product left behind
check(!dev.timedOut, `make dev kept running (a server started): ${devText}`);
check(/no server/i.test(devText) && /yet/i.test(devText), `make dev does not say that no server exists yet: ${devText}`);
check(!/serves on|listening|http:\/\/127/i.test(devText), `make dev started a server: ${devText}`);
console.error("dev output:", devText.slice(0, 300), "calls:", calls(shim.log).join(" | "));
finish();
