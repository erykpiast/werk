// How an exit that werk did not cause is sorted. See #chat-crash-retry, #chat-exit-ends-turns and
// #chat-dead-agent.

/** What the pane says under a turn that started, when the agent exited. */
export const EXIT_STARTED = "the agent exited before the reply ended";
/** What the pane says under a turn that never started, when the agent exited. */
export const EXIT_UNSTARTED = "the agent exited before this message got an answer";

/** An error that fails the same way on a second run: a login problem, a missing credential or a bad flag. */
const NO_RETRY =
  /log(?:ged)? ?in|sign(?:ed)? ?in|credential|api[ _-]?key|auth(?:entication|orization|orized)?\b|unauthori[sz]ed|unknown (?:option|argument|flag)|unrecognized (?:option|argument|flag)|invalid (?:option|argument|flag)|invalid api|not on the program search list|command not found/i;

/** True when a second run of the agent cannot fix this error. */
export function retryCannotFix(error: string): boolean {
  return NO_RETRY.test(error);
}

/** The whole error of an exit: its error output, else the last error result, else its code. */
export function exitError(exit: {
  code: number | null;
  stderr: string;
  lastError: string | undefined;
}): string {
  return (
    exit.stderr.trim() || exit.lastError || `the agent exited with code ${exit.code ?? "unknown"}`
  );
}
