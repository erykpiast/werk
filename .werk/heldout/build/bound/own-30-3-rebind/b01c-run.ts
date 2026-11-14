// Runs in its own process, so the search list of git is set before it starts. Prints one JSON line.
import { runGit } from "../server/pipeline/git";
import { openWorktree } from "../server/pipeline/worktree";

const target = process.env.FG_TARGET as string;
const [a, b] = await Promise.all([openWorktree(target, "app/1"), openWorktree(target, "app/2")]);
const bad = await runGit(["checkout", "no-such-branch-here"], { cwd: target });
console.log(JSON.stringify({ a, b, bad }));
