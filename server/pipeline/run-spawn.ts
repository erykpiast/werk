// Starts a run of a subtree as a detached command-line process that the server does not wait for.
// The process is the run: it records the start, holds the run while it lives and records the end.
// See #build-run-guard, #ui-build-resume and #ui-build-button.
import { dirname, join } from "node:path";

export type RunStart = {
  kind: "resume" | "restart" | "build";
  subtree: string;
  /** The project folder, where the command line finds the map. */
  projectDir: string;
};

/** Resolves to the refusal text when the process ends at once with an error, and to nothing otherwise. */
export type RunSpawner = (start: RunStart) => Promise<string | undefined>;

/** How long a start waits for an early refusal: a refused or crashed start ends well inside it. */
const EARLY_MS = 2000;

const main = join(import.meta.dirname, "..", "cli", "main.ts");

/**
 * The command line of a start: a resume is a run, a restart is a confirmed restart, and a build is a
 * plan that runs its tickets in the same process. See #ui-build-button.
 */
export function runArgv(start: Pick<RunStart, "kind" | "subtree">): string[] {
  switch (start.kind) {
    case "resume":
      return ["run", start.subtree];
    case "restart":
      return ["restart", start.subtree, "--confirm"];
    case "build":
      return ["plan", start.subtree, "--run"];
  }
}

const detached: RunSpawner = async (start) => {
  const proc = Bun.spawn([process.execPath, main, ...runArgv(start)], {
    cwd: start.projectDir,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
    detached: true,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const early = await Promise.race([
    proc.exited,
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), EARLY_MS);
    }),
  ]);
  clearTimeout(timer);
  if (early === undefined || early === 0) {
    proc.unref();
    return undefined;
  }
  const text = (await new Response(proc.stderr).text()).trim();
  return text === "" ? `the run ended at once with exit code ${early}` : text;
};

let spawner: RunSpawner = detached;

/** Swaps the spawner; a test passes its own and calls this again with no argument to restore. */
export function setRunSpawner(next?: RunSpawner): void {
  spawner = next ?? detached;
}

export async function spawnRun(start: RunStart): Promise<string | undefined> {
  return spawner(start);
}

export const projectOf = (mapDir: string) => dirname(mapDir);
