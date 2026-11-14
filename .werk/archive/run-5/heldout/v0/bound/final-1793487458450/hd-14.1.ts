import { project } from "./hd-lib.ts";
import { appCopy, check, finish, need, killTree, opener, post, projectList, repo, startServe, tmp, tokenOf, waitListening } from "./hd-lib-G.ts";

const app = appCopy();
const p = project();
const other = repo(tmp(), "other");
const op = opener(tmp());
const s = startServe(app, p.dir, { WERK_USER_DIR: p.home, WERK_OPEN: op.program });
try {
	await waitListening(s);
	check(s.url.startsWith("http://127.0.0.1:"), "listens on loopback");
	const before = JSON.stringify(await projectList(s.url));
	const r1 = await post(s.url, "/projects", undefined, { path: other });
	check(r1.status >= 400 && r1.status < 500, `request without token refused, got ${r1.status}`);
	const r1b = await post(s.url, "/projects", "wrong-token", { path: other });
	check(r1b.status === 403, `wrong token refused, got ${r1b.status}`);
	check(JSON.stringify(await projectList(s.url)) === before, "state changed after refused request");
	const html = await (await fetch(`${s.url}/`)).text();
	const token = tokenOf(html);
	need(token && token.length > 20, `token on the page: ${html}`);
	const r2 = await post(s.url, "/projects", token, { path: other });
	check(r2.status === 200, `request with token succeeds, got ${r2.status}`);
	check((await projectList(s.url)).length === JSON.parse(before).length + 1, "the accepted request changed the state");
	check(!s.output().includes(token as string), "server log contains the token");
} finally {
	killTree(s.proc);
}
finish();
