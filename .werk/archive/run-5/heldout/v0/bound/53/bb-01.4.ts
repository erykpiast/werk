// 01.4: the documents of a fresh clone.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { check, finish, root } from "./bb-A-lib.ts";
import { execFileSync } from "node:child_process";

const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");
check(tracked.includes("README.md"), "README.md is not tracked");
const readme = read("README.md");
check(/werk/i.test(readme) && /(is|helps)\b/i.test(readme.split("\n").slice(0, 6).join(" ")), `README does not say what werk is: ${readme.slice(0, 300)}`);
check(/start|make dev|make\b/i.test(readme) && /make dev/.test(readme), "README does not say how to start werk (make dev)");

check(tracked.includes("AGENTS.md"), "AGENTS.md is not tracked");
const agents = read("AGENTS.md");
check(/make dev/.test(agents), "AGENTS.md does not say how to run development (make dev)");
check(/make check/.test(agents) && /make fix/.test(agents) && /`make`/.test(agents), "AGENTS.md does not say which make target runs the checks (make, make check, make fix)");
check(/folder/i.test(agents) && /\.e2e\.ts/.test(agents) && /\.test\.ts/.test(agents), "AGENTS.md does not say where to find things (folders, test file names)");
check(/werk show how/.test(agents) && /follow every one/i.test(agents) && /before you change code/i.test(agents), "AGENTS.md does not tell the agent to list the build-rule cards and follow every one before changing code");
const withoutSuffixes = agents.replace(/\.e2e\.ts|\.test\.ts/g, "");
check(!/\b[\w./-]+\.(ts|tsx|js)\b/.test(withoutSuffixes), `AGENTS.md lists a source file: ${withoutSuffixes.match(/\b[\w./-]+\.(ts|tsx|js)\b/)?.[0]}`);
check(!/\bsrc\/[\w-]+/.test(agents) && !/\bmodules?\b/i.test(agents), "AGENTS.md lists modules or source paths");
const imp = agents.split("\n").find((l) => /^-?\s*@\S*agent-instructions\.md/.test(l.trim()));
check(!!imp, "AGENTS.md does not import the shared werk agent instructions");
// The imported file lives in the map folder, which a clone of this tree does not carry; only the import line is checked.
const claude = read("CLAUDE.md").split("\n").filter((l) => l.trim() !== "");
check(claude.length === 1 && claude[0]?.trim() === "@AGENTS.md", `CLAUDE.md is not one line importing AGENTS.md: ${JSON.stringify(claude)}`);

check(!tracked.some((f) => /(^|\/)(\.claude\/)?skills\//.test(f) || /(^|\/)SKILL\.md$/.test(f)), "the repository has project skills");
check(!tracked.some((f) => /(^|\/)\.mcp\.json$/.test(f)), "the repository has an .mcp.json");
check(!/mcpServers/.test(read(".claude/settings.json")), "the shared settings define MCP servers");
check(!existsSync(join(root, ".claude/skills")) && !existsSync(join(root, ".agents/skills")), "a skills folder exists");
void readdirSync;
finish();
