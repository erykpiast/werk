import { readdirSync } from "node:fs";
import {
	appended,
	check,
	finish,
	instructionsText,
	join,
	killTree,
	project,
	readFileSync,
	replyRunning,
	root,
	rule,
	startChat,
} from "./bb-lib23.ts";

const p = project();
rule(p, "real-db", "Tests run against a real database", "how");
const chat = await startChat({
	entry: join(root, "src/cli/werk.ts"),
	cwd: p.dir,
	home: p.home,
	script: { roles: { chat: { replies: [replyRunning()] } } },
});
try {
	await chat.send("hello");
	const launch = await chat.waitRecord((r) => r.kind === "launch");
	check(launch, "the fake agent was launched");
	const args = (launch?.args ?? []) as string[];
	const text = launch ? appended(launch) : undefined;
	check(
		text !== undefined,
		`the launch has --append-system-prompt: ${JSON.stringify(args).slice(0, 200)}`,
	);
	// the agent's own base prompt comes first: werk's text is appended, never put in place of it
	check(
		!args.some((a) => a === "--system-prompt" || a === "--system-prompt-file"),
		"the launch does not replace the agent's base prompt",
	);
	const instr = instructionsText();
	const at = text?.indexOf(instr.split("\n")[0] as string) ?? -1;
	const title = text?.indexOf("Tests run against a real database") ?? -1;
	check(at === 0, `the werk instructions open the appended text: at ${at}`);
	check(text?.includes(instr), "the whole instruction text is in the launch");
	check(
		title > (text?.length ? instr.length - 1 : 0),
		`the title comes after the instructions: ${title}`,
	);
	// no card id from werk's own map in the instructions: ids that source comments cite are werk's own cards
	const own = new Set<string>();
	const walk = (dir: string) => {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			if (["node_modules", "dist", ".werk-heldout", ".git"].includes(e.name))
				continue;
			const f = join(dir, e.name);
			if (e.isDirectory()) walk(f);
			else if (/\.(ts|tsx)$/.test(e.name))
				for (const m of readFileSync(f, "utf8").matchAll(
					/^\s*(?:\/\/|\/\*\*?)\s*(#[a-z][^:\n]*?):/gm,
				))
					for (const id of (m[1] as string).matchAll(
						/#([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)/g,
					))
						own.add(id[1] as string);
		}
	};
	for (const d of ["src", "client", "scripts", "tests"]) walk(join(root, d));
	check(
		own.size > 5,
		`found the ids of werk's own cards in source comments: ${own.size}`,
	);
	const cited = [...instr.matchAll(/#([a-z][a-z0-9:-]*)/g)].map(
		(m) => m[1] as string,
	);
	const clash = cited.filter((id) => own.has(id));
	check(
		clash.length === 0,
		`the instructions cite cards of werk's own map: ${clash.join(", ")}`,
	);
} finally {
	killTree(chat.proc);
}
finish();
