import { cpSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { check, finish, join, killTree, project, readFileSync, replyRunning, root, startChat, writeFileSync } from "./bb-lib23.ts";
import { cleanEnv, git, tmp } from "./zz-lib.ts";

const p = project();
const agentsDir = join(p.dir, ".claude", "agents");
const listing = () => {
	try {
		return readdirSync(agentsDir).sort();
	} catch {
		return [];
	}
};
const before = listing();
const chat = await startChat({ entry: join(root, "src/cli/werk.ts"), cwd: p.dir, home: p.home, script: { roles: { chat: { replies: [replyRunning()] } } } });
try {
	await chat.send("hello");
	const launch = await chat.waitRecord((r) => r.kind === "launch");
	const args = (launch?.args ?? []) as string[];
	const json = args[args.indexOf("--agents") + 1];
	check(args.includes("--agents") && json, `the launch record carries --agents: ${JSON.stringify(args).slice(0, 200)}`);
	const defs = JSON.parse(json ?? "{}") as Record<string, { description: string; prompt: string; tools?: string[] }>;
	const def = defs["test-scope"];
	check(def, `the launch includes the test-scope definition: ${Object.keys(defs)}`);
	const tools = def?.tools ?? [];
	check(tools.length > 0 && !tools.some((t) => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)), `the subagent is read-only: ${tools}`);
	const shipped = readFileSync(join(root, "src/agents/subagents/test-scope.md"), "utf8");
	check(shipped.includes((def?.prompt ?? "\0").slice(0, 80)), "the prompt is the shipped definition's text");
} finally {
	killTree(chat.proc);
}
check(JSON.stringify(listing()) === JSON.stringify(before), `the project's own subagent folder has no new file: ${listing()}`);

// werk's own repository: the entry is a link to the shipped definition
const entry = join(root, ".claude", "agents", "test-scope.md");
check(lstatSync(entry).isSymbolicLink(), "the entry in werk's own subagent folder is a link");
check(realpathSync(entry) === realpathSync(join(root, "src/agents/subagents/test-scope.md")), `the link points at the shipped definition: ${readlinkSync(entry)}`);

// replace the link with a plain copy, in a copy of the repository, and run `make lint`
const copy = join(tmp("bb-repo-"), "werk");
mkdirSync(copy);
for (const name of readdirSync(root)) {
	if ([".git", "node_modules", ".werk-heldout", "dist", "test-results"].includes(name)) continue;
	cpSync(join(root, name), join(copy, name), { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
}
symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
git(copy, "init", "-q", "-b", "main");
const lint = () => Bun.spawnSync(["make", "lint"], { cwd: copy, env: cleanEnv({}), stdout: "pipe", stderr: "pipe", timeout: 240000 });
const base = lint();
check(base.exitCode === 0, `make lint passes on the repository with the link: ${base.stdout}${base.stderr}`);
const target = join(copy, ".claude", "agents", "test-scope.md");
const text = readFileSync(join(copy, "src/agents/subagents/test-scope.md"), "utf8");
rmSync(target);
writeFileSync(target, text);
const bad = lint();
const out = `${bad.stdout}${bad.stderr}`;
check(bad.exitCode !== 0, "make lint fails with a plain copy in place of the link");
check(/test-scope\.md/.test(out), `make lint names the subagent entry: ${out.slice(-400)}`);
finish();
