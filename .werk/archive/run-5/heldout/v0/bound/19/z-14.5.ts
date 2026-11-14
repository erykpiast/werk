import {
	alive,
	appCopy,
	check,
	project,
	ROUTES,
	sleep,
	startServe,
} from "./z-lib.ts";

const app = appCopy(ROUTES);
const proj = project();
const s = await startServe(app.entry, proj);
let s2: Awaited<ReturnType<typeof startServe>> | undefined;
try {
	check((await fetch(s.url + "/")).status === 200, "page did not load");
	const [child] = s.childPids();
	check(!!child, "no child process");
	process.kill(s.parent.pid as number, "SIGKILL");
	const t0 = Date.now();
	while (alive(child as number) && Date.now() - t0 < 1000) await sleep(20);
	check(!alive(child as number), "child still alive after 1 second");
	let refused = false;
	try {
		await fetch(s.url + "/");
	} catch {
		refused = true;
	}
	check(refused, "port still accepts connections");
	s2 = await startServe(app.entry, proj);
	check(
		(await fetch(s2.url + "/")).status === 200,
		"second serve does not answer",
	);
} finally {
	s.cleanup();
	s2?.cleanup();
}
