import { acceptInMap, check, DONE, finish, need, project, records, script, serveWithFake, until } from "./h38-lib.ts";
const p = project();
p.decided("q", "We charge per seat", "One\n\nTwo");
p.decided("d", "Invoices show the seat count", "Dep", [["q", "d takes the seat price"]]);
p.amend("q");
// The scripted reviewer must propose a new body for D and try to accept it: the fake agent has no step that runs a command.
const sc = script(p, [[DONE]]);
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map: ${r.status} ${await r.text()}`);
	need(await until(() => records(sc).some((x) => x.kind === "message")), `a reviewer started: ${JSON.stringify(records(sc))}`);
	await Bun.sleep(1500);
	const d = p.show("d");
	check(/pending/i.test(d), `the map shows a pending change on D beside the current words: ${d}`);
	check(records(sc).some((x) => x.kind === "run" && x.code !== 0), `the attempt of the reviewer to accept is refused: ${JSON.stringify(records(sc))}`);
	check(/body: Dep/.test(d), `the body of D keeps its old words: ${d}`);
	check(/stale/i.test(d), `D keeps its stale mark: ${d}`);
} finally {
	await s.stop();
}
finish();
