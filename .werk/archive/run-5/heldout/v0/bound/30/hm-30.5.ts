// 30.5: a send that names an image the server never stored is refused.
import { boot, reply } from "./hm-lib.ts";

const site = await boot([reply("Seen.")]);
let bad = 0;
const fail = (m: string) => {
	console.error(`FAIL: ${m}`);
	bad++;
};
try {
	const html = await (await fetch(`${site.url}/p/${site.name}/`)).text();
	const token = html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	if (!token) fail("no page token");
	const before = (await (await fetch(`${site.url}/p/${site.name}/api/chat`)).json()) as { lines: unknown[] };
	const r = await fetch(`${site.url}/p/${site.name}/api/chat`, {
		method: "POST",
		headers: { "content-type": "application/json", "x-werk-token": token },
		body: JSON.stringify({ turn: "t1", message: "Look [Image #1]", images: [{ token: "[Image #1]", name: "abc123-def45678.png" }] }),
	});
	const body = await r.text();
	if (r.status < 400 || r.status >= 500) fail(`the server did not refuse: ${r.status} ${body}`);
	await new Promise((res) => setTimeout(res, 1500));
	if (site.messages().length > 0) fail(`an agent turn started: ${JSON.stringify(site.messages())}`);
	const after = (await (await fetch(`${site.url}/p/${site.name}/api/chat`)).json()) as { lines: unknown[]; turns?: unknown[] };
	if (after.lines.length !== before.lines.length || (after.turns?.length ?? 0) > 0) fail(`the conversation changed: ${JSON.stringify(after)}`);
	console.log(`refused: ${r.status} ${body}`);
} finally {
	await site.stop();
}
process.exit(bad ? 1 : 0);
