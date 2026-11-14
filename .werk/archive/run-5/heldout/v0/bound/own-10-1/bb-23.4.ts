import { appCopy, check, finish, join, killTree, need, readFileSync, replyRunning, startChat, tmp } from "./bb-lib23.ts";
import { werkIn } from "./zz-lib.ts";

// werk runs in dev mode from a checkout: a copy of this checkout's source, a git repository of its own
const app = appCopy();
const home = tmp("bb-home-");
const init = werkIn(app.dir, { WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${app.plugin}` }, "init");
need(init.code === 0, `werk init in the checkout: ${init.all}`);
const marker = "WERK-LAUNCHER-PROBE";
const chat = await startChat({
	entry: app.entry,
	cwd: app.dir,
	home,
	dev: true,
	preload: false,
	script: { roles: { chat: { replies: [replyRunning("werk target; echo exit=$?", "command -v werk")] } } },
});
try {
	await chat.send(marker);
	const runs = async () => {
		await chat.waitRecord((r) => r.kind === "run" && String(r.command).startsWith("command -v"));
		return chat.record().filter((r) => r.kind === "run");
	};
	const [call, where] = await runs();
	check(call, "the agent ran the command");
	const text = `${call?.stdout}${call?.stderr}`;
	check(!/not found/i.test(text), `the agent sees no "command missing" error: ${text}`);
	// `werk target` with no target set prints the command line's own refusal
	check(/no target repository/.test(text), `the agent sees the result of the command line: ${text}`);
	const found = String(where?.stdout ?? "").trim();
	check(found.startsWith(join(home, "bin")), `the agent finds werk in the launcher folder: ${found}`);
	const launcher = readFileSync(join(home, "bin", "werk"), "utf8");
	check(launcher.includes(app.entry), `the launcher runs the checkout's command line: ${launcher}`);
	// a terminal that the person opens: the server's environment and the person's path stay as they were
	const terminal = Bun.spawnSync(["sh", "-c", "command -v werk"], { env: { PATH: process.env.PATH ?? "", HOME: home }, stdout: "pipe", stderr: "pipe" });
	check(!terminal.stdout.toString().includes(join(home, "bin")), `a terminal of the person has no werk from the launcher: ${terminal.stdout.toString()}`);
} finally {
	killTree(chat.proc);
}
finish();
