// Runs the checkout's own runCli with a verbs folder chosen by WERK_VERBS_DIR, as main.ts does.
import { runCli } from "../server/cli/run";

const code = await runCli(
  process.argv.slice(2),
  { out: (t) => console.log(t), err: (t) => console.log(t) },
  process.env.WERK_VERBS_DIR,
);
process.exit(code);
