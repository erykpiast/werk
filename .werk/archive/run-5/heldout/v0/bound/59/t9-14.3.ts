import { appCopy, serveCopy, tokenOf } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const app = appCopy();
const s = await serveCopy(app, { WERK_USER_DIR: tmp() });
try {
	const token = await tokenOf(s.url);
	const pid = async () => (await (await fetch(`${s.url}/test/answer`)).text()).trim();
	const before = await pid();
	const boom = await fetch(`${s.url}/test/throw`, { method: "POST", headers: { "x-werk-token": token } });
	ok(boom.status === 500, `the throwing route answers a server error: ${boom.status}`);
	const next = await fetch(`${s.url}/test/change`, { method: "POST", headers: { "x-werk-token": token } });
	ok(next.status === 200, `the next valid changing request succeeds: ${next.status}`);
	ok((await pid()) === before, "the server runs in the same process");
	ok(s.proc.exitCode === null, "the server did not exit");
	const lsof = Bun.spawnSync(["lsof", "-nP", `-iTCP:${s.port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().split("\n").filter(Boolean);
	ok(lsof.length === 1, `one process listens on the same port: ${lsof}`);
} finally {
	await s.stop();
}
done();
