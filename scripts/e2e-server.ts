// Starts the browser test server, and refuses when the fake agent is not first on PATH.
import { join } from "node:path";
import { assertFakeFirst } from "../test/clean-env";

const fakeDir = join(import.meta.dirname, "..", "test", "fake-bin");
try {
  assertFakeFirst(process.env.PATH, fakeDir);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const port = process.argv[2] ?? "5199";
const proc = Bun.spawn(["bunx", "vite", "--host", "127.0.0.1", "--port", port, "--strictPort"], {
  stdio: ["inherit", "inherit", "inherit"],
});
process.on("SIGTERM", () => proc.kill());
process.on("SIGINT", () => proc.kill());
process.exit(await proc.exited);
