// Starts a run of a subtree as a detached command-line process that the server does not wait for.
// The process is the run: it records the start, holds the run while it lives and records the end.
// See #build-run-guard and #ui-build-resume.
import { dirname, join } from "node:path";

export type RunStart = {
  kind: "resume" | "restart";
  subtree: string;
  /** The project folder, where the command line finds the map. */
  projectDir: string;
};

export type RunSpawner = (start: RunStart) => void;

const main = join(import.meta.dirname, "..", "cli", "main.ts");

/** The command line of a start: a resume is a run, a restart is a confirmed restart. */
export function runArgv(start: Pick<RunStart, "kind" | "subtree">): string[] {
  return start.kind === "resume" ? ["run", start.subtree] : ["restart", start.subtree, "--confirm"];
}

const detached: RunSpawner = (start) => {
  const proc = Bun.spawn([process.execPath, main, ...runArgv(start)], {
    cwd: start.projectDir,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    detached: true,
  });
  proc.unref();
};

let spawner: RunSpawner = detached;

/** Swaps the spawner; a test passes its own and calls this again with no argument to restore. */
export function setRunSpawner(next?: RunSpawner): void {
  spawner = next ?? detached;
}

export function spawnRun(start: RunStart): void {
  spawner(start);
}

export const projectOf = (mapDir: string) => dirname(mapDir);
