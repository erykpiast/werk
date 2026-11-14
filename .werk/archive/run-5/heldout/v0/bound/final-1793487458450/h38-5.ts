import { acceptInMap, check, DONE, finish, need, project, records, script, serveWithFake, until } from "./h38-lib.ts";
const p = project();
p.decided("q", "We charge per seat", "One\n\nTwo");
p.decided("d", "Invoices show the seat count", "Dep", [["q", "d takes the seat price"]]);
// W: an open card that depends on Q and on an open basis X
p.card("x", "Open basis");
p.card("w", "Waiting card");
p.run("link w q", "link", "w", "q", "--type", "depends_on", "--why", "w takes q");
p.run("link w x", "link", "w", "x", "--type", "depends_on", "--why", "w takes x");
// P: a decided card that depends on Q and on a postponed card Z, so it carries a paused mark
p.decided("z", "Zed", "Zed words");
p.decided("p", "Paused card", "Pee", [["q", "p takes q"], ["z", "p takes z"]]);
p.run("postpone z", "reopen", "z", "--reason", "postponed", "--why", "later");
const pBefore = p.show("p");
const wBefore = p.show("w");
need(/paused/i.test(pBefore), `P carries a paused mark before the amend: ${pBefore}`);
p.amend("q");
const sc = script(p, [[DONE]]);
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map: ${r.status} ${await r.text()}`);
	need(await until(() => records(sc).some((x) => x.kind === "message")), `a reviewer started: ${JSON.stringify(records(sc))}`);
	await Bun.sleep(1500);
	const prompt = String(records(sc).find((x) => x.kind === "message")?.line);
	check(/#d\b/.test(prompt), `the prompt names D: ${prompt}`);
	check(!/#w\b/.test(prompt), `the prompt does not ask for a review of W: ${prompt}`);
	const pShown = p.show("p");
	check(/paused/i.test(pShown), `the paused mark on P is still shown: ${pShown}`);
	const wShown = p.show("w");
	console.log(`W before:\n${wBefore}\nW after:\n${wShown}`);
	check(/wait/i.test(wShown), `W still shows that it waits for its basis: ${wShown}`);
} finally {
	await s.stop();
}
finish();
