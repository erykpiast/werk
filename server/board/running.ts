// Whether a session runs: a start with no end, and a live process. See #pipe-builder-running.
import { isAbsolute, join } from "node:path";
import type { BoardState } from "./fold";

/** The session log folder, beside the board log. A relative session log path is read from it. */
export const SESSION_LOG_DIR = "sessions";

/** True when a process with this id exists. A signal of zero only tests. */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code === "EPERM";
  }
}

export function isRunning(
  board: BoardState,
  session: string,
  alive: (pid: number) => boolean = processAlive,
): boolean {
  const started = board.sessions?.[session];
  return started !== undefined && !started.ended && alive(started.pid);
}

/** The file of a session log: an absolute path stays, a relative one is read from the log folder. */
export function sessionLogPath(logDir: string, log: string): string {
  return isAbsolute(log) ? log : join(logDir, log);
}
