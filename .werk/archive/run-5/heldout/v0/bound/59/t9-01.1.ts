import { cleanEnv, done, ok } from "./t9-lib.ts";
import { repoCopy, sh } from "./t9-a-lib.ts";

const d = repoCopy();
const h = sh(["make"], d);
ok(h.code === 0, `make exits 0: ${h.out}`);
const wants: Record<string, RegExp> = {
	"unit tests": /^\s*test\s+\S.*test/im,
	"tests with coverage": /^\s*test-coverage\s+\S/m,
	typecheck: /^\s*typecheck\s+\S/m,
	lint: /^\s*lint\s+\S/m,
	"end to end": /^\s*e2e\s+\S/m,
	"all checks": /^\s*check\s+\S/m,
	fix: /^\s*fix\s+\S/m,
	dev: /^\s*dev\s+\S/m,
};
for (const [name, re] of Object.entries(wants)) ok(re.test(h.out), `help lists ${name}:\n${h.out}`);

// `make dev` must say that no server exists yet and must not start one. A server never exits, so stop the whole group after a while.
const proc = Bun.spawn(["make", "dev"], {
	cwd: d,
	env: cleanEnv({ WERK_USER_DIR: `${d}-u`, WERK_OPEN: "/usr/bin/true" }),
	stdout: "pipe",
	stderr: "pipe",
	detached: true,
});
const timer = setTimeout(() => {
	try {
		process.kill(-proc.pid, "SIGKILL");
	} catch {}
}, 10000);
const text = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
clearTimeout(timer);
try {
	process.kill(-proc.pid, "SIGKILL");
} catch {}
ok(/no server exists yet/i.test(text), `make dev says no server exists yet; got: ${text.slice(0, 600)}`);
ok(!/werk serves on|listening/i.test(text), `make dev does not start a server; got: ${text.slice(0, 600)}`);
done();
