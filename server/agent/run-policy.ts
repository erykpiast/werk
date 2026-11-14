// What a pipeline agent launch gets by role: its settings, its tools and its instructions.
// See #pipe-agent-runner, #pipe-agent-board-env, #pipe-judge-read-only and #how-agent-role.

export const ROLES = [
  "builder",
  "grader",
  "reviewer",
  "arbiter",
  "step-author",
  "spec-writer",
  "ticket-writer",
  "binder",
  "classifier",
  "run-review",
] as const;
export type Role = (typeof ROLES)[number];

export const SESSION_ENV = "WERK_SESSION";
export const SCRATCH_MAP_ENV = "WERK_SCRATCH_MAP";

/** The settings that name a project: its decision log, its board log and its pipeline log. */
export const PROJECT_ENV = ["WERK_LOG", "WERK_BOARD", "WERK_PIPELINE"];

/** The roles that read a project's map and board, so they get its settings. */
const PROJECT_ROLES: Role[] = ["builder", "run-review"];

/** The roles that write to the map, so they get the agent instructions. */
const WRITER_ROLES: Role[] = ["builder", "run-review"];

/** A judge reads a diff and the code, and changes nothing. The arbiter reads like a judge. */
const JUDGE_ROLES: Role[] = ["grader", "reviewer", "arbiter"];

/** The calls a judge may make. Every other call is refused by the agent runtime. */
export const JUDGE_TOOLS = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
];

/** What a builder may run with no ask: the standard edit tools plus make and git. */
export const BUILDER_ALLOW = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Bash(make:*)",
  "Bash(git:*)",
];

/** The plan writers: one-shot agents with no project settings that write only the files a request names. */
const PLAN_WRITER_ROLES: Role[] = ["spec-writer", "ticket-writer"];

/** What a plan writer may read and run with no ask. Writes are added per request, for the named files only. */
export const WRITER_READ_TOOLS = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git status:*)",
  "Bash(git ls-files:*)",
  "Bash(git grep:*)",
];

export const isJudge = (role: Role): boolean => JUDGE_ROLES.includes(role);
export const isPlanWriter = (role: Role): boolean => PLAN_WRITER_ROLES.includes(role);
export const getsProject = (role: Role): boolean => PROJECT_ROLES.includes(role);
export const getsInstructions = (role: Role): boolean => WRITER_ROLES.includes(role);

export type Env = Record<string, string | undefined>;

/**
 * The environment of a launch before the launch config adds the role: project settings all together or
 * not at all, and the session tag. A builder takes its project settings from `project`, else from the
 * starting process. Every other role gets none, even when the starting process holds them.
 */
export function agentEnv(
  role: Role,
  base: Env,
  options: { session: string; project?: Env; scratchMap?: string },
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value !== undefined && !PROJECT_ENV.includes(name)) env[name] = value;
  }
  if (getsProject(role)) {
    const source = options.project ?? base;
    for (const name of PROJECT_ENV) {
      const value = source[name];
      if (value !== undefined) env[name] = value;
    }
  }
  if (role === "builder" && options.scratchMap !== undefined) {
    env[SCRATCH_MAP_ENV] = options.scratchMap;
  }
  env[SESSION_ENV] = options.session;
  return env;
}

/** The permission rules that let a plan writer write one file. A rule path that starts with two slashes is absolute. */
export function writeRules(path: string): string[] {
  const rulePath = path.startsWith("/") ? `/${path}` : path;
  return [`Write(${rulePath})`, `Edit(${rulePath})`];
}

/**
 * The permission arguments of a role. A judge has a fixed list and no way to ask for more. A plan writer
 * has the judge's reads and writes only to the files in `writes`; the mode refuses every other call
 * without an ask. Only a builder gets the auto mode. The step author gets no tools.
 */
export function permissionArgs(role: Role, writes: string[] = []): string[] {
  if (isPlanWriter(role)) {
    return [
      "--tools",
      ["Read", "Grep", "Glob", "Bash", "Write", "Edit"].join(","),
      "--allowedTools",
      [...WRITER_READ_TOOLS, ...writes.flatMap(writeRules)].join(","),
      "--permission-mode",
      "dontAsk",
    ];
  }
  if (isJudge(role)) {
    return [
      "--tools",
      ["Read", "Grep", "Glob", "Bash"].join(","),
      "--allowedTools",
      JUDGE_TOOLS.join(","),
      "--permission-mode",
      "dontAsk",
    ];
  }
  // The step author reads text only: it has no tool at all.
  if (role === "step-author") return ["--tools", ""];
  if (role === "builder") {
    return ["--permission-mode", "auto", "--allowedTools", BUILDER_ALLOW.join(",")];
  }
  return [];
}

/** The arguments after the program name: one-shot, streaming JSON in and out. */
export function agentArgs(
  role: Role,
  extra: string[] = [],
  model?: string,
  writes: string[] = [],
): string[] {
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    ...permissionArgs(role, writes),
    ...(model === undefined ? [] : ["--model", model]),
    ...extra,
  ];
}
