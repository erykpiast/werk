import { delimiter } from "node:path";
import { both, DONE, fakeAgent, ok, werk } from "./g-lib.ts";

export const appended = (l: { args: string[] }) => l.args[l.args.indexOf("--append-system-prompt") + 1] ?? "";
export const allRoles = (dir: string) => fakeAgent(dir, Object.fromEntries(["chat", "builder", "diagram"].map((r) => [r, { replies: [DONE, DONE, DONE] }])));
/** The person starts a build pass for a ticket of the project. Throws when the command line has no such verb. */
export async function buildPass(dir: string, env: Record<string, string>, ticket = "t1") {
  const child = Bun.spawn(["bun", `${import.meta.dir}/../server/cli/main.ts`, "build", ticket], { cwd: dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (/unknown verb/.test(out + err)) throw new Error(`werk build: ${(out + err).trim()}`);
  return { out, err, code };
}
/** A real build rule under the root of the build rules. */
export async function rule(dir: string, id: string, title: string, decide = true) {
  await ok(dir, "add", id, "--title", title, "--parent", "how");
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "edit", id, "--who", "me");
  await ok(dir, "edit", id, "--no-basis", "a root of its own");
  await ok(dir, "kill", id, "--form", "revisit");
  if (decide) await ok(dir, "status", id, "decided");
}
export { delimiter, both, werk };
