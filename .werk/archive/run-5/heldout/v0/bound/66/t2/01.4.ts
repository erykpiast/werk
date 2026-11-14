import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./lib.ts";
import { drop, scratch } from "./lib-A.ts";

// A fresh clone: the tracked files of this checkout in a new folder.
const d = scratch();
const read = (f: string) => readFileSync(join(d, f), "utf8");

const readme = read("README.md");
check(/werk\b[\s\S]{0,40}\b(is|helps)\b/i.test(readme) && /pipeline|map/i.test(readme), "README says what werk is");
check(/make dev/.test(readme), "README says how to start werk (make dev)");

const agents = read("AGENTS.md");
check(/make dev/.test(agents), "AGENTS.md says how to run development (make dev)");
check(/make check/.test(agents) && /make fix/.test(agents), "AGENTS.md names make targets for the checks (make check, make fix)");
check(/`make`/.test(agents), "AGENTS.md says to run make to list every target");
for (const t of ["test", "typecheck", "lint", "e2e"])
	check(new RegExp(`make ${t}\\b`).test(agents) || /make check/.test(agents), `AGENTS.md says which make target runs ${t}`);
check(/server code/i.test(agents) && /client code/i.test(agents) && /\.e2e\.ts/.test(agents) && /\.test\.ts/.test(agents), "AGENTS.md says where to find things (folders, test file names)");
check(/werk show how/.test(agents) && /build-rule cards/.test(agents) && /follow every one/.test(agents) && /before you change code/i.test(agents), "AGENTS.md tells the agent to list the build-rule cards and follow every one before it changes code");
const stripped = agents.replace(/\*\.?(e2e|test)\.ts|\.(e2e|test)\.ts/g, "");
check(!/\b(src|client)\/[\w./-]+/.test(stripped) && !/[\w-]+\.(ts|tsx|js)\b/.test(stripped), "AGENTS.md lists no source files or modules");
check(/^@\.werk\/agent-instructions\.md\s*$/m.test(agents), "AGENTS.md includes the shared werk agent instructions (@.werk/agent-instructions.md)");

const claudeLines = read("CLAUDE.md").split("\n").filter((l) => l.trim() !== "");
check(claudeLines.length === 1 && claudeLines[0]?.trim() === "@AGENTS.md", `CLAUDE.md is one line importing AGENTS.md: ${JSON.stringify(claudeLines)}`);

for (const p of [".claude/skills", ".agents/skills", "skills", ".mcp.json", ".claude/mcp.json"])
	check(!existsSync(join(d, p)), `repository has no ${p}`);
const settings = JSON.parse(read(".claude/settings.json"));
check(!("mcpServers" in settings) && !("enabledMcpjsonServers" in settings), "settings declare no MCP servers");
drop(d);
finish();
