// Reads the facts of the machine that the health test judges. See #build-watchdog.
import { cpus, loadavg, userInfo } from "node:os";
import type { MachineFacts } from "./machine-health";

async function text(command: string[]): Promise<string> {
  try {
    const proc = Bun.spawn(command, { stdout: "pipe", stderr: "ignore" });
    const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return out;
  } catch {
    return "";
  }
}

/** The load, the processor count, the user's process count and the limit on them. */
export async function readMachineFacts(): Promise<MachineFacts> {
  const processes = (await text(["ps", "-u", String(userInfo().uid), "-o", "pid="]))
    .split("\n")
    .filter((line) => line.trim() !== "").length;
  const limit = Number((await text(["sh", "-c", "ulimit -u"])).trim());
  return {
    load1: loadavg()[0] ?? 0,
    cpus: cpus().length,
    processes,
    ...(Number.isFinite(limit) && limit > 0 ? { processLimit: limit } : {}),
  };
}
