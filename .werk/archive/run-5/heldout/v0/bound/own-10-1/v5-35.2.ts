// 35.2: the first write in a fresh project hides the detail files from git.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "./v5-lib.ts";
import {
	build,
	check,
	events,
	finish,
	need,
	pipelinePath,
	ticketProject,
} from "./v5-pipe.ts";

const p = ticketProject();
const ignorePath = join(dirname(p.mapLog), ".gitignore");
const rules = () =>
	existsSync(ignorePath) ? readFileSync(ignorePath, "utf8") : "";
need(
	!/transcripts|checks/.test(rules()),
	"the ignore rules start without the detail folders",
);
need(!existsSync(pipelinePath(p)), "no step has run yet");
build(p);
const status = git(p.dir, "status", "--porcelain", "-uall");
check(
	existsSync(pipelinePath(p)) && /\.werk\/pipeline\.jsonl/.test(status),
	`the pipeline log shows as a new file that git can track: ${status}`,
);
const detail = events(p).flatMap((e) =>
	typeof e.file === "string" ? [e.file] : [],
);
check(
	detail.length >= 2,
	`the build wrote a transcript file and a check output file: ${detail}`,
);
for (const f of detail) {
	check(existsSync(join(dirname(p.mapLog), f)), `the detail file ${f} exists`);
	check(
		!status.includes(f),
		`the detail file ${f} does not show in the git status: ${status}`,
	);
}
const lines = () =>
	rules()
		.split("\n")
		.map((l) => l.trim());
const first = lines();
for (const folder of ["transcripts", "checks"]) {
	check(
		first.filter(
			(l) => l === `${folder}/` || l === `/${folder}/` || l === folder,
		).length === 1,
		`the ignore rules name ${folder} one time: ${first}`,
	);
}
build(p);
const second = lines();
for (const folder of ["transcripts", "checks"]) {
	check(
		second.filter(
			(l) => l === `${folder}/` || l === `/${folder}/` || l === folder,
		).length === 1,
		`after a second build the ignore rules name ${folder} one time: ${second}`,
	);
}
finish();
