import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root } from "./t9-lib.ts";

const read = (f: string) => readFileSync(join(root, f), "utf8");
const readme = read("README.md");
ok(/werk/i.test(readme) && /(helps|is a|tool|pipeline)/i.test(readme), "README says what werk is");
ok(/make dev/.test(readme) && /make/.test(readme), "README says how to start it");

const agents = read("AGENTS.md");
ok(/make dev/.test(agents), "agent file says how to run development");
for (const t of ["make fix", "make check"]) ok(agents.includes(t), `agent file names ${t}`);
ok(/make/.test(agents) && /\.e2e\.ts/.test(agents) && /\.test\.ts/.test(agents), "agent file says which make target / test suffix runs each check, and where things are");
ok(/werk show how/.test(agents) && /follow every one/i.test(agents), "agent file tells the agent to list the build-rule cards and follow every one");
ok(!/\b(src|client|scripts)\/[\w./-]+\.(ts|tsx)\b/.test(agents) && !/\.(ts|tsx)\b/.test(agents.replace(/\.e2e\.ts|\.test\.ts/g, "")), "agent file lists no module and no source file");
ok(/^@\.werk\/agent-instructions\.md\s*$/m.test(agents), "agent file includes the shared werk agent instructions");

const claude = read("CLAUDE.md").split("\n").filter((l) => l.trim() !== "");
ok(claude.length === 1 && claude[0] === "@AGENTS.md", `CLAUDE.md is one line importing the agent file: ${JSON.stringify(claude)}`);

ok(!existsSync(join(root, ".claude/skills")) && !existsSync(join(root, ".agents")), "no project skills");
ok(!existsSync(join(root, ".mcp.json")), "no .mcp.json");
const settings = JSON.parse(read(".claude/settings.json"));
ok(!("mcpServers" in settings) && !("enabledMcpjsonServers" in settings), "no MCP servers in the shared settings");
done();
