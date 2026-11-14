import { appCopy, serveCopy, tokenOf } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const app = appCopy();
const s = await serveCopy(app, { WERK_USER_DIR: tmp() });
/** Sends a changing request with a chosen Host header; curl keeps the header as given. */
const post = (host: string, token: string) =>
	Number(Bun.spawnSync(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", "-H", `Host: ${host}`, "-H", `x-werk-token: ${token}`, `${s.url}/test/change`]).stdout.toString());
try {
	const token = await tokenOf(s.url);
	const bad = post("evil.example.com", token);
	ok(bad === 403, `a request with a non-loopback Host is refused: ${bad}`);
	const bad2 = post("192.168.1.5:80", token);
	ok(bad2 === 403, `a request with an address Host is refused: ${bad2}`);
	ok((await (await fetch(`${s.url}/test/state`)).text()) === "0", "refused requests changed nothing");
	const good = post(`localhost:${s.port}`, token);
	ok(good === 200, `a request with Host localhost succeeds: ${good}`);
} finally {
	await s.stop();
}
done();
