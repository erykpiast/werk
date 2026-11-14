import { check, project, run, user, writeScript } from "./t05_lib";
const dir = project();
const script = writeScript(dir, { build: { replies: [[{ ask: { id: "perm-1", tool: "Bash", input: { command: "ls" } } }, { crash: true }]] } });
const r = await run(dir, script, "build", user("go"));
const ask = r.lines.find((l) => l.type === "control_request");
check(ask && ask.request_id === "perm-1" && ask.request.subtype === "can_use_tool", `no ask: ${r.out}`);
check(!r.out.includes("tool_result"), `tool result present: ${r.out}`);
check(r.code !== 0 && !r.lines.some((l) => l.type === "result"), `exit ${r.code} lines ${r.out}`);
console.log("ok");
