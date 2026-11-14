import { change, check, finish, projectCount, start, tokenFrom } from "./bb-E-serve.ts";

const { s, other } = await start();
try {
	check(s.url.startsWith("http://127.0.0.1:"), `not a loopback address: ${s.url}`);
	const n0 = await projectCount(s);
	const refused = await change(s, other);
	check(refused.status === 403, `changing request without the token: status ${refused.status}, want a refusal (403)`);
	check((await projectCount(s)) === n0, "the state changed after the refused request");

	const page = await (await fetch(s.url)).text();
	const token = await tokenFrom(s);
	check(token.length > 20 && page.includes(token), "no token in the placeholder page");
	const ok = await change(s, other, { "x-werk-token": token });
	check(ok.status === 200, `changing request with the token: status ${ok.status}: ${await ok.text()}`);
	check((await projectCount(s)) === n0 + 1, "the request with the token did not change the state");
	check(!s.output().includes(token), `the server log shows the token:\n${s.output()}`);
} finally {
	await s.stop();
}
finish();
