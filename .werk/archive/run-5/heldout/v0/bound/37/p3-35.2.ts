import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build, events, planned, status } from "./p3-35-lib.ts";
import { check, finish } from "./p3-lib.ts";

const p = planned();
const ignore = join(p.dir, ".werk", ".gitignore");
check(
	!existsSync(ignore),
	"the project has no ignore rules before the first step",
);
build(p);
const st = status(p);
check(
	/\?\? \.werk\/pipeline\.jsonl/.test(st),
	`the pipeline log shows as a new file that git can track:\n${st}`,
);
check(
	!/transcripts\//.test(st) && !/checks\//.test(st),
	`the transcript file and the check output file do not show in git status:\n${st}`,
);
const files = (events(p) as { type: string; file?: string }[])
	.filter((e) => e.type === "ended" && e.file)
	.map((e) => e.file as string);
check(
	files.some((f) => f.startsWith("transcripts/")) &&
		files.some((f) => f.startsWith("checks/")),
	`one session and one check wrote a detail file: ${files.join(",")}`,
);
const rules = () =>
	(existsSync(ignore) ? readFileSync(ignore, "utf8") : "")
		.split("\n")
		.map((l) => l.trim());
check(
	rules().includes("transcripts/") && rules().includes("checks/"),
	`the ignore rules name both detail folders: ${rules().join("|")}`,
);
build(p);
const again = rules();
check(
	again.filter((l) => l === "transcripts/").length === 1 &&
		again.filter((l) => l === "checks/").length === 1,
	`after a second build each folder is named once: ${again.join("|")}`,
);
finish();
