import { join } from "node:path";
import { project } from "./hd-lib.ts";
import { appCopy, check, finish, killTree, readFileSync, startServe, tmp, writeFileSync } from "./hd-lib-G.ts";
import { existsSync } from "node:fs";

const app = appCopy();
const p = project();
const file = join(p.home, "projects.json");
const content = "this is [not a valid list\n{";
writeFileSync(file, content);
const s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
try {
	const code = await Promise.race([s.wait(), Bun.sleep(30000).then(() => -999)]);
	check(code !== 0 && code !== -999, `start must fail, exit ${code}`);
	check(s.output().includes(file), `error names the list file ${file}: ${s.output()}`);
	check(!/serves on/.test(s.output()), "a server started");
	const kids = s.proc.pid ? Bun.spawnSync(["pgrep", "-P", String(s.proc.pid)]).stdout.toString().trim() : "";
	check(kids === "" && s.proc.exitCode !== null, "a process still runs");
	check(readFileSync(file, "utf8") === content, "list file content changed");
	check(!existsSync(join(p.home, "server.lock")), "the machine lock stays behind");
} finally {
	killTree(s.proc);
}
finish();
