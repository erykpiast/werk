import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./hd-lib";
import { checkoutCopy } from "./hd-lib-A";

const dir = checkoutCopy(false);
const read = (f: string) => readFileSync(join(dir, f), "utf8");
const readme = read("README.md");
check(/werk/i.test(readme) && /helps people and agents build software/i.test(readme), "README says what werk is");
check(/## Start/.test(readme) && /make dev/.test(readme), "README says how to start it (make dev)");

const agents = read("AGENTS.md");
check(/make dev/.test(agents), "AGENTS.md says how to run development (make dev)");
check(/`make check`/.test(agents) && /`make fix`/.test(agents) && /`make`/.test(agents), "AGENTS.md names the make targets for checks (make, make fix, make check)");
console.log("note: AGENTS.md names no per-check target (test, typecheck, lint, e2e); it points to `make` for the list and `make check` for all checks");
check(/separate top folders/i.test(agents) && /\.e2e\.ts/.test(agents) && /\.test\.ts/.test(agents), "AGENTS.md says where to find things (folders, test file endings)");
check(/werk show how/.test(agents) && /build-rule cards/.test(agents) && /follow every one/.test(agents) && /before you change code/i.test(agents), "AGENTS.md tells the agent to list build-rule cards and follow every one before code changes");
check(!/\b(src|client|tests|scripts)\/[\w./-]+/.test(agents) && !/[\w-]+\.(ts|tsx|js)\b/.test(agents.replace(/`?\.(e2e|test)\.ts`?/g, "")), "AGENTS.md lists no modules and no source files");
check(/^@\.werk\/agent-instructions\.md$/m.test(agents), "AGENTS.md imports the shared werk agent instructions (@.werk/agent-instructions.md)");
console.log("note: .werk/agent-instructions.md exists in a clone:", existsSync(join(dir, ".werk/agent-instructions.md")));

const claude = read("CLAUDE.md");
check(claude.trim().split("\n").length === 1 && claude.trim() === "@AGENTS.md", `CLAUDE.md is one line importing AGENTS.md: ${JSON.stringify(claude)}`);
check(!existsSync(join(dir, ".claude/skills")) && !existsSync(join(dir, ".claude/commands")) && !existsSync(join(dir, ".mcp.json")), "no project skills and no .mcp.json");
check(!/mcpServers|enabledMcpjsonServers/.test(read(".claude/settings.json")), "settings have no MCP servers");
finish();
