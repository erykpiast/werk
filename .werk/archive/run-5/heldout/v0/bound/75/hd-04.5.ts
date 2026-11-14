import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, tmp, werkIn } from "./hd-lib.ts";
const d = tmp("werk-nomap-");
need(!existsSync(join(d, ".werk")), "start with no map");
const env = { WERK_USER_DIR: tmp("werk-home-") };
for (const args of [["show"], ["add", "x", "--title", "T"]]) {
	const r = werkIn(d, env, ...args);
	check(r.code !== 0, `${args[0]} fails: exit ${r.code} ${r.all}`);
	check(/no map/i.test(r.all), `${args[0]} says no map was found: ${r.all}`);
	check(readdirSync(d).length === 0, `${args[0]} left the folder empty (no verb ran): ${readdirSync(d)}`);
}
finish();
