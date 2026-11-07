// Starts the browser test server: a real werk server on a copy of the fixture project, in dev mode.
// It refuses when the fake agent is not first on PATH. See #how-test-browser.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertFakeFirst } from "../test/clean-env";

const root = join(import.meta.dirname, "..");
const fakeDir = join(root, "test", "fake-bin");
try {
  assertFakeFirst(process.env.PATH, fakeDir);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const port = process.argv[2] ?? "5199";
// The folder is named by the port, so a browser test can append to the log as the command line does.
export const projectDir = (port: string) => join(tmpdir(), `werk-e2e-project-${port}`);
const project = projectDir(port);
rmSync(project, { recursive: true, force: true });
mkdirSync(project);
mkdirSync(join(project, ".werk"));
cpSync(join(root, "e2e", "fixture", "log.jsonl"), join(project, ".werk", "log.jsonl"));
writeFileSync(join(project, ".werk", ".gitignore"), "*\n!.gitignore\n!log.jsonl\n");

const proc = Bun.spawn(
  [process.execPath, join(root, "server", "cli", "main.ts"), "serve", "--dev", "--port", port],
  { cwd: project, stdio: ["inherit", "inherit", "inherit"] },
);
const stop = () => proc.kill();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const code = await proc.exited;
rmSync(project, { recursive: true, force: true });
process.exit(code);
