// The post-edit hook: formats and lints the file an agent saved. See #how-cc-hooks.
// It never blocks the edit: the errors that remain go back as context.
import { join } from "node:path";

const BIOME = join(import.meta.dirname, "..", "node_modules", ".bin", "biome");

/** Runs Biome with safe fixes on the file named in the hook input; returns what remains. */
export async function postEdit(input: string, cwd: string): Promise<string> {
  let file: unknown;
  try {
    file = JSON.parse(input)?.tool_input?.file_path;
  } catch {
    return "";
  }
  if (typeof file !== "string") return "";
  const proc = Bun.spawn(
    [BIOME, "check", "--write", "--files-ignore-unknown=true", "--no-errors-on-unmatched", file],
    { cwd, stdout: "pipe", stderr: "pipe" },
  );
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return (await proc.exited) === 0 ? "" : `${out}${err}`.trim();
}

if (import.meta.main) {
  const remaining = await postEdit(await Bun.stdin.text(), process.cwd());
  if (remaining !== "") {
    console.log(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: remaining },
      }),
    );
  }
}
