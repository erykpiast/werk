import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serveOnce } from "./t9-d-lib.ts";
import { done, ok, project } from "./t9-lib.ts";

const p = project();
const file = join(p.u, "projects.json");
mkdirSync(p.u, { recursive: true });
const content = "this is { not a list\n";
writeFileSync(file, content);
const r = serveOnce(p.dir, { WERK_USER_DIR: p.u }, ["--port", "0"], 20000);
ok(r.code !== 0, `the start fails: exit ${r.code}: ${r.out}`);
ok(r.out.includes(file) || r.out.includes("projects.json"), `the error names the list file: ${r.out}`);
ok(!/serves on/.test(r.out), `no server started: ${r.out}`);
ok(readFileSync(file, "utf8") === content, "the list file is unchanged");
// No server runs: the machine lock names no live server port.
const lock = join(p.u, "server.lock");
let listening = false;
try {
	const info = JSON.parse(readFileSync(lock, "utf8")) as { port?: number };
	if (info.port) listening = await fetch(`http://127.0.0.1:${info.port}/`).then(() => true, () => false);
} catch {}
ok(!listening, "no server answers");
done();
