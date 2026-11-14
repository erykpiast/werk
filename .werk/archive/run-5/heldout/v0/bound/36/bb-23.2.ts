import { appended, check, finish, join, killTree, project, replyRunning, root, rule, startChat } from "./bb-lib23.ts";

const p = project();
rule(p, "one-log", "Use one log per service", "how");
rule(p, "json-lines", "Each log line is JSON", "one-log");
// the parent opens again; its decided child stays decided
const re = p.werk("reopen", "one-log", "--reason", "postponed", "--why", "not now");
if (re.code !== 0) throw new Error(`reopen: ${re.all}`);
if (!/status.*open/i.test(p.show("one-log"))) console.error(p.show("one-log"));
rule(p, "real-db", "Tests run against a real database", "how");
const chat = await startChat({ entry: join(root, "src/cli/werk.ts"), cwd: p.dir, home: p.home, script: { roles: { chat: { replies: [replyRunning()] } } } });
try {
	await chat.send("hello");
	const launch = await chat.waitRecord((r) => r.kind === "launch");
	const text = launch ? appended(launch) : undefined;
	check(text !== undefined, "the launch has an appended prompt");
	check(text?.includes("Tests run against a real database"), "the title list holds the decided rule");
	check(text?.includes("Each log line is JSON"), "the title list holds the decided child of the open card");
	check(!text?.includes("Use one log per service"), "the title list does not hold the open rule");
} finally {
	killTree(chat.proc);
}
finish();
