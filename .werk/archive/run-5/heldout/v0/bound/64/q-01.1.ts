import { appCopy, cleanEnv, done, ok, root, tmp } from "./q-lib.ts";

const help = Bun.spawnSync(["make", "--no-print-directory"], { cwd: root, env: cleanEnv(), stdout: "pipe", stderr: "pipe" });
const text = help.stdout.toString();
ok(help.exitCode === 0, "make with no target exits 0: " + help.stderr.toString());
const rows = text.split("\n").map((l) => l.trim().match(/^(\S+)\s+(\S.*)$/)).filter((m) => m !== null) as RegExpMatchArray[];
const has = (name: string) => rows.some((m) => m[1] === name && m[2].length > 0);
const wanted: [string, string][] = [
	["test", "the unit tests"], ["test-coverage", "tests with coverage"], ["typecheck", "typecheck"], ["lint", "lint"],
	["e2e", "end to end"], ["check", "the run of all checks"], ["fix", "the fix target"], ["dev", "the dev target"], ["build", "the build of the executable"],
];
for (const [name, what] of wanted) ok(has(name), `the list has a target with a description for ${what} (${name}); got:\n${text}`);

// `make dev` in a copy, so the checkout gets no lock file. It must not start a server.
const app = appCopy(false);
const u = tmp();
const p = Bun.spawn(["make", "--no-print-directory", "-C", app.dir, "dev"], { env: cleanEnv({ WERK_USER_DIR: u }), stdout: "pipe", stderr: "pipe" });
let out = "";
const pump = async (s: ReadableStream<Uint8Array>) => { const d = new TextDecoder(); for await (const c of s) out += d.decode(c); };
pump(p.stdout as ReadableStream<Uint8Array>); pump(p.stderr as ReadableStream<Uint8Array>);
const exited = await Promise.race([p.exited.then(() => true), Bun.sleep(8000).then(() => false)]);
const tree = (pid: number): number[] => {
	const kids = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	return [pid, ...kids.flatMap(tree)];
};
const stillRunning = !exited;
for (const pid of tree(p.pid).reverse()) try { process.kill(pid, "SIGKILL"); } catch {}
ok(/no server/i.test(out), "make dev says that no server exists yet: " + out.slice(0, 300));
ok(!stillRunning && !/serves on/.test(out), "make dev does not start a server: " + out.slice(0, 300));
done();
