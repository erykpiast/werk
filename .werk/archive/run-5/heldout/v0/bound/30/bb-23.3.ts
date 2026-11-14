import { appended, check, finish, instructionsText, join, killTree, project, replyRunning, root, startChat } from "./bb-lib23.ts";

const p = project();
const chat = await startChat({ entry: join(root, "src/cli/werk.ts"), cwd: p.dir, home: p.home, script: { roles: { chat: { replies: [replyRunning()] } } } });
try {
	await chat.send("hello");
	const launch = await chat.waitRecord((r) => r.kind === "launch");
	const text = launch ? appended(launch) : undefined;
	check(text?.includes(instructionsText()), "the launch shows the werk agent instructions");
	check(!/build rules/i.test(text ?? ""), `the launch holds no build-rule title list: ${(text ?? "").slice(-300)}`);
	check(!/^\s*- #/m.test(text ?? ""), "the launch holds no list line with a card id");
} finally {
	killTree(chat.proc);
}
finish();
