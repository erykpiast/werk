// Step 01.4: the documents alone start the work.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root } from "./lib.ts";

const read = (f: string) => readFileSync(join(root, f), "utf8");
const readme = read("README.md");
ok(/werk/i.test(readme) && /pipeline|decision map|helps/i.test(readme), "README says what werk is");
ok(/make dev/.test(readme) && /make/.test(readme), "README says how to start it");

const agents = read("AGENTS.md");
ok(/make dev/.test(agents), "AGENTS.md says how to run development");
ok(/make check/.test(agents) && /make fix/.test(agents) && /`make`/.test(agents), "AGENTS.md names the make targets that run the checks");
ok(/server/i.test(agents) && /client/i.test(agents) && /\.e2e\.ts/.test(agents) && /\.test\.ts/.test(agents), "AGENTS.md says where to find things");
ok(/werk show how/.test(agents) && /follow every one/i.test(agents) && /before you change code/i.test(agents), "AGENTS.md tells the agent to list the build-rule cards and follow every one before code changes");
const paths = agents.match(/[\w./-]+\/[\w./-]+|(?<![\w.])[\w-]+\.(?:ts|tsx|js)\b/g) ?? [];
const sources = paths.filter((p) => /^(src|client|server|scripts|tests)\b/.test(p) || /^[\w-]+\.(ts|tsx|js)$/.test(p));
ok(sources.length === 0, `AGENTS.md lists no module or source file: ${sources.join(", ")}`);
const imports = agents.split("\n").filter((l) => l.startsWith("@"));
ok(imports.length === 1 && /agent-instructions/.test(imports[0] ?? ""), `AGENTS.md imports the shared werk agent instructions: ${imports.join("|")}`);

const claude = read("CLAUDE.md").split("\n").filter((l) => l.trim() !== "");
ok(claude.length === 1 && claude[0]?.trim() === "@AGENTS.md", `CLAUDE.md is one line importing AGENTS.md: ${JSON.stringify(claude)}`);

ok(!existsSync(join(root, ".claude/skills")) && !existsSync(join(root, ".claude/commands")), "the repository has no project skills");
ok(!existsSync(join(root, ".mcp.json")), "the repository has no MCP servers");
const settings = JSON.parse(read(".claude/settings.json"));
ok(settings.mcpServers === undefined && settings.enabledMcpjsonServers === undefined, "the settings name no MCP server");
done();
