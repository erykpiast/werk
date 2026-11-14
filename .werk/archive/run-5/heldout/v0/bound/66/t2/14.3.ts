// No throwing route exists in the product: a test route that throws is added in a copy of the source.
import { check, finish } from "./lib.ts";
import { copyWithTestRoutes, kidsOf, startServer, token } from "./lib-E14.ts";

const c = copyWithTestRoutes();
const { s } = await startServer(c.entry, { extra: { BUN_OPTIONS: `--preload ${c.dir}/scripts/verbs-plugin.ts` } });
try {
	const tok = await token(s.url);
	const kids = kidsOf(s.proc.pid as number);
	const r = await fetch(`${s.url}/test/throw`, { method: "POST", headers: { "x-werk-token": tok } });
	check(r.status === 500, `throwing route answers a server error: ${r.status}`);
	const ok = await fetch(`${s.url}/test/change`, { method: "POST", headers: { "x-werk-token": tok } });
	check(ok.status === 200, `next changing request succeeds: ${ok.status}`);
	check(JSON.stringify(kidsOf(s.proc.pid as number)) === JSON.stringify(kids), "server child process changed");
	check(s.proc.exitCode === null, "serve exited");
	check((s.output().match(/serves on/g) ?? []).length === 1, "more than one start");
	check((await fetch(`${s.url}/`)).status === 200, "same port still serves");
} finally { await s.stop(); }
finish();
