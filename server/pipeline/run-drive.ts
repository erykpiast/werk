// Drives a started run to its end and prints its result. See #agents-cli-run.
import type { Io } from "../cli/registry";
import type { RunHandle } from "./run-loop";
import { reviewLines } from "./run-review";

/** Stops the run on a signal, waits for its end and prints it. Returns the exit code. */
export async function driveRun(handle: RunHandle, io: Io): Promise<number> {
  const handlers = (["SIGINT", "SIGTERM", "SIGHUP"] as const).map((name) => {
    const handler = () => handle.stop(`stopped by ${name}`);
    process.on(name, handler);
    return [name, handler] as const;
  });
  const result = await handle.done;
  for (const [name, handler] of handlers) process.off(name, handler);

  io.out(`run ${result.run}: ${result.how}: ${result.reason}`);
  io.out(`merged: ${result.merged.length === 0 ? "none" : result.merged.join(", ")}`);
  for (const parked of result.parked) io.out(`parked: ${parked.id}: ${parked.reason}`);
  if (result.waiting.length > 0) io.out(`waiting on a parked ticket: ${result.waiting.join(", ")}`);
  if (result.unbuilt.length > 0) io.out(`not built: ${result.unbuilt.join(", ")}`);
  if (result.review) for (const line of reviewLines(result.review)) io.out(line);
  if (result.proposalError !== undefined) io.err(`decisions: ${result.proposalError}`);
  return result.how === "finished" && result.parked.length === 0 && !result.proposalError ? 0 : 1;
}
