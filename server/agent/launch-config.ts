// The arguments and environment of an agent launch. See #agents-instructions,
// #agents-subagents, #agents-launcher, #how-agent-role and #agents-build-rule-titles.
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { buildRuleTitles, type FoldedMap, formatBuildRuleTitles } from "./build-rule-titles";

/** werk's own source root, where the shipped files live. */
export const SOURCE_DIR = join(import.meta.dirname, "..", "..");

/** The shipped files, as paths relative to the source root and to a project root. */
export const INSTRUCTIONS_PATH = "server/agent/instructions.md";
export const SUBAGENT_PATHS: Record<string, string> = {
  "test-scope": "server/agent/subagents/test-scope.md",
};
export const LAUNCHER_DIR = join(SOURCE_DIR, "server", "agent", "launcher");

export const ROLE_ENV = "WERK_AGENT_ROLE";
/** Settings that carry the server's token; the agent never gets them. */
const TOKEN_ENV = ["WERK_TOKEN", "WERK_SERVER_TOKEN"];

export type LaunchOptions = {
  role: string;
  /** The project's root folder; its own copy of a shipped file is not added twice. */
  projectDir?: string;
  /** The folded map, for the build-rule titles. */
  map?: FoldedMap;
  /** Whether the agent gets the agent instructions, their subagents and the build-rule titles. Default: yes. */
  instructions?: boolean;
  /** The environment the agent starts from. */
  baseEnv?: Record<string, string | undefined>;
  sourceDir?: string;
  launcherDir?: string;
};

export type LaunchConfig = { args: string[]; env: Record<string, string> };

function same(a: string, b: string): boolean {
  return existsSync(a) && existsSync(b) && readFileSync(a, "utf8") === readFileSync(b, "utf8");
}

type AgentDefinition = { description: string; prompt: string; tools?: string[] };

/** Reads a subagent file: front matter with description and tools, then the prompt. */
export function parseSubagent(text: string): { name: string; definition: AgentDefinition } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error("a subagent file starts with front matter");
  const fields: Record<string, string> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) fields[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  const { name, description } = fields;
  if (!name || !description) throw new Error("a subagent file names itself and describes itself");
  const definition: AgentDefinition = { description, prompt: (match[2] ?? "").trim() };
  if (fields.tools) definition.tools = fields.tools.split(",").map((tool) => tool.trim());
  return { name, definition };
}

export function buildLaunchConfig(options: LaunchOptions): LaunchConfig {
  const sourceDir = options.sourceDir ?? SOURCE_DIR;
  const launcherDir = options.launcherDir ?? LAUNCHER_DIR;
  const held = (relative: string) =>
    options.projectDir !== undefined &&
    same(join(sourceDir, relative), join(options.projectDir, relative));

  const given = options.instructions !== false;
  const imported = held(INSTRUCTIONS_PATH);
  const parts: string[] = [];
  if (given && !imported) {
    parts.push(readFileSync(join(sourceDir, INSTRUCTIONS_PATH), "utf8").trim());
  }
  if (given && options.map) {
    const titles = formatBuildRuleTitles(buildRuleTitles(options.map));
    if (titles !== "") parts.push(titles);
  }

  const args: string[] = [];
  if (parts.length > 0) args.push("--append-system-prompt", parts.join("\n\n"));

  const agents: Record<string, AgentDefinition> = {};
  for (const relative of imported || !given ? [] : Object.values(SUBAGENT_PATHS)) {
    const projectCopy = options.projectDir && join(options.projectDir, ".claude", "agents");
    const file = join(sourceDir, relative);
    const { name, definition } = parseSubagent(readFileSync(file, "utf8"));
    if (projectCopy && same(file, join(projectCopy, `${name}.md`))) continue;
    agents[name] = definition;
  }
  if (Object.keys(agents).length > 0) args.push("--agents", JSON.stringify(agents));

  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(options.baseEnv ?? process.env)) {
    if (value !== undefined && !TOKEN_ENV.includes(name)) env[name] = value;
  }
  env[ROLE_ENV] = options.role;
  const rest = (env.PATH ?? "").split(delimiter).filter((dir) => dir !== "" && dir !== launcherDir);
  env.PATH = [launcherDir, ...rest].join(delimiter);
  return { args, env };
}
