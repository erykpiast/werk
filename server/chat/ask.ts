// A question from the agent: how a control request is read, what the pane is told of it, and how an
// answer goes back. See #chat-approval, #chat-question-form and #chat-always-allow.

/** The tool that asks the person a question instead of running anything. */
export const QUESTION_TOOL = "AskUserQuestion";

export type FormOption = { label: string; description: string };
export type FormQuestion = {
  question: string;
  header: string;
  multi: boolean;
  options: FormOption[];
};
export type Form = { questions: FormQuestion[] };

/** The rules and folders that Claude Code suggested for an Always allow. */
export type Grant = { rules: string[]; dirs: string[] };

/** A question as the server holds it. */
export type Ask = {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  reason: string;
  grant: Grant;
  form: Form | undefined;
};

/** A question as the pages read it. */
export type PublicAsk = {
  id: string;
  tool: string;
  /** The whole call, as indented JSON. */
  call: string;
  reason: string;
  /** What Always allow would store, or undefined when no suggestion came. */
  rule: string | undefined;
  form: Form | undefined;
};

/** What a person picked for one question of a form. */
export type Pick = { labels: string[]; other: string };

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;
const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** The allowed-tool entry of one suggested rule: the tool, with its content in parentheses. */
function ruleEntry(rule: unknown): string | undefined {
  const tool = str(obj(rule)?.toolName);
  if (tool === undefined || tool === "") return undefined;
  const content = str(obj(rule)?.ruleContent);
  return content === undefined || content === "" ? tool : `${tool}(${content})`;
}

/** Only the suggestions that allow a rule or add a folder: werk applies no other change. */
export function grantOf(suggestions: unknown): Grant {
  const rules: string[] = [];
  const dirs: string[] = [];
  for (const raw of Array.isArray(suggestions) ? suggestions : []) {
    const suggestion = obj(raw);
    if (suggestion?.type === "addRules" && suggestion.behavior === "allow") {
      const list = Array.isArray(suggestion.rules) ? suggestion.rules : [];
      for (const rule of list) {
        const entry = ruleEntry(rule);
        if (entry !== undefined && !rules.includes(entry)) rules.push(entry);
      }
    } else if (suggestion?.type === "addDirectories") {
      for (const dir of strings(suggestion.directories)) if (!dirs.includes(dir)) dirs.push(dir);
    }
  }
  return { rules, dirs };
}

/** The form of a question call, or undefined when the input is not a list of questions. */
export function formOf(input: Obj): Form | undefined {
  if (!Array.isArray(input.questions) || input.questions.length === 0) return undefined;
  const questions: FormQuestion[] = [];
  for (const raw of input.questions) {
    const entry = obj(raw);
    const question = str(entry?.question);
    if (!entry || question === undefined || question === "" || !Array.isArray(entry.options)) {
      return undefined;
    }
    const options: FormOption[] = [];
    for (const item of entry.options) {
      const label = str(obj(item)?.label);
      if (label === undefined || label === "") return undefined;
      options.push({ label, description: str(obj(item)?.description) ?? "" });
    }
    questions.push({
      question,
      header: str(entry.header) ?? "",
      multi: entry.multiSelect === true,
      options,
    });
  }
  return { questions };
}

/** The reason Claude Code gave, as it was sent: a text, or the text inside an object. */
function reasonOf(value: unknown): string {
  return str(value) ?? str(obj(value)?.reason) ?? "";
}

/** The question that a control request holds, or undefined for any other line. */
export function parseAsk(event: Obj): Ask | undefined {
  if (event.type !== "control_request") return undefined;
  const id = str(event.request_id);
  const request = obj(event.request);
  if (id === undefined || request?.subtype !== "can_use_tool") return undefined;
  const tool = str(request.tool_name) ?? "";
  const input = obj(request.input) ?? {};
  return {
    id,
    tool,
    input,
    reason: reasonOf(request.decision_reason),
    grant: grantOf(request.permission_suggestions),
    form: tool === QUESTION_TOOL ? formOf(input) : undefined,
  };
}

/** The id of a question that the agent withdrew, or undefined for any other line. */
export function cancelledAsk(event: Obj): string | undefined {
  return event.type === "control_cancel_request" ? str(event.request_id) : undefined;
}

/** Everything that Always allow stores, as the words the button shows. */
export function ruleText(grant: Grant): string | undefined {
  const all = [...grant.rules, ...grant.dirs];
  return all.length === 0 ? undefined : all.join(", ");
}

export function publicAsk(ask: Ask): PublicAsk {
  return {
    id: ask.id,
    tool: ask.tool,
    call: JSON.stringify(ask.input, null, 2),
    reason: ask.reason,
    rule: ruleText(ask.grant),
    form: ask.form,
  };
}

/** The picks of a request body, one per question, or undefined when the shape is wrong. */
export function picksOf(value: unknown, form: Form): Pick[] | undefined {
  if (!Array.isArray(value) || value.length !== form.questions.length) return undefined;
  const picks: Pick[] = [];
  for (const raw of value) {
    const entry = obj(raw);
    if (!entry || !Array.isArray(entry.labels)) return undefined;
    const labels = strings(entry.labels);
    if (labels.length !== entry.labels.length) return undefined;
    const other = entry.other === undefined ? "" : str(entry.other);
    if (other === undefined) return undefined;
    picks.push({ labels, other: other.trim() });
  }
  return picks;
}

/** One line per answered question: For "<question>": <picked labels>. A question with no pick has none. */
export function answerText(form: Form, picks: Pick[]): string {
  const lines: string[] = [];
  for (const [index, question] of form.questions.entries()) {
    const pick = picks[index];
    if (!pick) continue;
    const picked = [...pick.labels, ...(pick.other === "" ? [] : [pick.other])];
    if (picked.length > 0) lines.push(`For "${question.question}": ${picked.join(", ")}`);
  }
  return lines.join("\n");
}

export type Decision =
  | { behavior: "allow"; input: Obj; grant?: Grant }
  | { behavior: "deny"; message: string };

/** The permission answer that goes back on the agent's input, with the id of the question. */
export function controlResponse(id: string, decision: Decision): unknown {
  if (decision.behavior === "deny") {
    return {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: id,
        response: { behavior: "deny", message: decision.message },
      },
    };
  }
  const { grant } = decision;
  const updates: unknown[] = [];
  if (grant && grant.rules.length > 0) {
    updates.push({
      type: "addRules",
      rules: grant.rules.map((entry) => {
        const open = entry.indexOf("(");
        return open < 0
          ? { toolName: entry }
          : { toolName: entry.slice(0, open), ruleContent: entry.slice(open + 1, -1) };
      }),
      behavior: "allow",
      destination: "session",
    });
  }
  if (grant && grant.dirs.length > 0) {
    updates.push({ type: "addDirectories", directories: grant.dirs, destination: "session" });
  }
  return {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: id,
      response: {
        behavior: "allow",
        updatedInput: decision.input,
        ...(updates.length === 0 ? {} : { updatedPermissions: updates }),
      },
    },
  };
}
