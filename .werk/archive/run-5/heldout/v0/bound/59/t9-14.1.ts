import { appCopy, serveCopy, tokenOf } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const app = appCopy();
const s = await serveCopy(app, { WERK_USER_DIR: tmp() });
try {
	ok(/serves on http:\/\/127\.0\.0\.1:\d+/.test(s.output()), `the server listens on a loopback address: ${s.output()}`);
	const state = async () => (await (await fetch(`${s.url}/test/state`)).text()).trim();
	const refused = await fetch(`${s.url}/test/change`, { method: "POST" });
	ok(refused.status === 403, `a changing request with no token is refused: ${refused.status}`);
	ok((await state()) === "0", "the state did not change");
	const token = await tokenOf(s.url);
	const good = await fetch(`${s.url}/test/change`, { method: "POST", headers: { "x-werk-token": token } });
	ok(good.status === 200, `the request with the token succeeds: ${good.status}`);
	ok((await state()) === "1", "the state changed once");
	ok(!s.output().includes(token), `the server log shows no line with the token:\n${s.output()}`);
} finally {
	await s.stop();
}
done();
