// Helpers of the build steps: a project with a planned ticket on the board, a build of it, and the pipeline log.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { check, finish, git, need, project, repo, tmp, type Project } from "./hh-lib.ts";
import { FAKE_BIN, records, script, type Step } from "./hh-lib38.ts";

export { check, finish, git, need, project, repo, tmp, FAKE_BIN, records, script };
export type { Step };

export function ticketProject(): Project {
	const p = project();
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id: "app/01", title: "Title app/01", blockers: [], column: "ready" })}\n`);
	return p;
}

/** Sets the project's target: a git repository with a main branch. */
export function withTarget(p: Project): void {
	const r = repo(tmp(), "target-repo");
	need(p.werk("target", r).code === 0, "target set");
}

/** Starts a build of the ticket with the given environment; the step needs the build operation of the command line. */
export function build(p: Project, env: Record<string, string> = {}, ...extra: string[]) {
	const r = Bun.spawnSync(["bun", "--preload", join(import.meta.dir, "../scripts/verbs-plugin.ts"), join(import.meta.dir, "../src/cli/werk.ts"), "build", "app/01", ...extra], {
		cwd: p.dir,
		env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") as [string, string][]), WERK_USER_DIR: p.home, PATH: `${FAKE_BIN}:${process.env.PATH}`, ...env },
		stdout: "pipe",
		stderr: "pipe",
		timeout: 120000,
	});
	const all = r.stdout.toString() + r.stderr.toString();
	need(!/unknown verb/.test(all), `the command line has a build operation: ${all.split("\n")[0]}`);
	return { code: r.exitCode ?? -1, all };
}

export function events(p: Project): Record<string, unknown>[] {
	const path = pipelineLogPath(p.mapLog);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
