import { describe, expect, test } from "bun:test";
import {
  answerText,
  cancelledAsk,
  controlResponse,
  formOf,
  grantOf,
  parseAsk,
  picksOf,
  publicAsk,
  ruleText,
} from "./ask";

const request = (extra: Record<string, unknown> = {}, tool = "Bash") => ({
  type: "control_request",
  request_id: "r1",
  request: { subtype: "can_use_tool", tool_name: tool, input: { command: "ls" }, ...extra },
});

describe("parseAsk", () => {
  test("reads the tool, the call, the reason and the suggested rule", () => {
    const ask = parseAsk(
      request({
        decision_reason: { type: "other", reason: "A network call" },
        permission_suggestions: [
          {
            type: "addRules",
            rules: [{ toolName: "Bash", ruleContent: "ls:*" }, { toolName: "Read" }, { nope: 1 }],
            behavior: "allow",
          },
          { type: "addRules", rules: [{ toolName: "Edit" }], behavior: "deny" },
          { type: "addDirectories", directories: ["/a", "/a", 3] },
          { type: "setMode", mode: "plan" },
        ],
      }),
    );
    expect(ask).toMatchObject({
      id: "r1",
      tool: "Bash",
      input: { command: "ls" },
      reason: "A network call",
      grant: { rules: ["Bash(ls:*)", "Read"], dirs: ["/a"] },
    });
    expect(publicAsk(ask as NonNullable<typeof ask>)).toEqual({
      id: "r1",
      tool: "Bash",
      call: '{\n  "command": "ls"\n}',
      reason: "A network call",
      rule: "Bash(ls:*), Read, /a",
      form: undefined,
    });
  });

  test("a text reason is kept, and a missing one is empty", () => {
    expect(parseAsk(request({ decision_reason: "why" }))?.reason).toBe("why");
    expect(parseAsk(request())?.reason).toBe("");
    expect(ruleText(grantOf(undefined))).toBeUndefined();
  });

  test("any other line is not a question", () => {
    expect(parseAsk({ type: "assistant" })).toBeUndefined();
    expect(parseAsk({ type: "control_request", request: { subtype: "can_use_tool" } })).toBe(
      undefined,
    );
    expect(parseAsk({ ...request(), request: { subtype: "interrupt" } })).toBeUndefined();
    expect(cancelledAsk({ type: "control_cancel_request", request_id: "r1" })).toBe("r1");
    expect(cancelledAsk({ type: "result" })).toBeUndefined();
  });
});

const input = {
  questions: [
    {
      question: "Which store?",
      header: "Store",
      multiSelect: true,
      options: [{ label: "File", description: "One file" }, { label: "Db" }],
    },
  ],
};

describe("the question form", () => {
  test("a question tool call with questions is a form", () => {
    const ask = parseAsk(request({ input }, "AskUserQuestion"));
    expect(ask?.form).toEqual({
      questions: [
        {
          question: "Which store?",
          header: "Store",
          multi: true,
          options: [
            { label: "File", description: "One file" },
            { label: "Db", description: "" },
          ],
        },
      ],
    });
    expect(parseAsk(request({ input }))?.form).toBeUndefined();
  });

  test("a malformed list of questions is not a form", () => {
    expect(formOf({})).toBeUndefined();
    expect(formOf({ questions: [] })).toBeUndefined();
    expect(formOf({ questions: [{ question: "q" }] })).toBeUndefined();
    expect(formOf({ questions: [{ question: "q", options: [{}] }] })).toBeUndefined();
  });

  test("the answer is one line per question with the picked labels and the typed text", () => {
    const form = formOf(input);
    if (!form) throw new Error("no form");
    expect(answerText(form, [{ labels: ["File", "Db"], other: "" }])).toBe(
      'For "Which store?": File, Db',
    );
    expect(answerText(form, [{ labels: [], other: "Other" }])).toBe('For "Which store?": Other');
    expect(answerText(form, [{ labels: [], other: "" }])).toBe("");
    expect(picksOf([{ labels: ["File"] }], form)).toEqual([{ labels: ["File"], other: "" }]);
    expect(picksOf([{ labels: ["File"], other: " x " }], form)).toEqual([
      { labels: ["File"], other: "x" },
    ]);
    expect(picksOf([], form)).toBeUndefined();
    expect(picksOf([{ labels: [1] }], form)).toBeUndefined();
    expect(picksOf([{ labels: [], other: 2 }], form)).toBeUndefined();
    expect(picksOf("x", form)).toBeUndefined();
  });
});

describe("controlResponse", () => {
  test("a deny carries its message", () => {
    expect(controlResponse("r1", { behavior: "deny", message: "no" })).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "r1",
        response: { behavior: "deny", message: "no" },
      },
    });
  });

  test("an allow sends the call back unchanged, with the grant as session permissions", () => {
    expect(controlResponse("r1", { behavior: "allow", input: { a: 1 } })).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "r1",
        response: { behavior: "allow", updatedInput: { a: 1 } },
      },
    });
    const granted = controlResponse("r1", {
      behavior: "allow",
      input: {},
      grant: { rules: ["Bash(ls:*)", "Read"], dirs: ["/a"] },
    }) as { response: { response: { updatedPermissions: unknown[] } } };
    expect(granted.response.response.updatedPermissions).toEqual([
      {
        type: "addRules",
        rules: [{ toolName: "Bash", ruleContent: "ls:*" }, { toolName: "Read" }],
        behavior: "allow",
        destination: "session",
      },
      { type: "addDirectories", directories: ["/a"], destination: "session" },
    ]);
  });
});
