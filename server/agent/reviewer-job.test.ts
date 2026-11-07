import { expect, test } from "bun:test";
import { REVIEWER_MODEL, reviewerArgs, reviewerPrompt } from "./reviewer-job";

test("the arguments run one auto-mode session on the reviewer model with werk allowed", () => {
  const args = reviewerArgs(["--append-system-prompt", "x"]);
  const after = (flag: string) => args[args.indexOf(flag) + 1];
  expect(after("--permission-mode")).toBe("auto");
  expect(after("--allowedTools")).toBe("Bash(werk:*)");
  expect(after("--model")).toBe(REVIEWER_MODEL);
  expect(args.slice(-2)).toEqual(["--append-system-prompt", "x"]);
});

test("the prompt names the changed card and every marked card", () => {
  const prompt = reviewerPrompt("b", ["c", "k"]);
  expect(prompt).toContain("amend of #b");
  expect(prompt).toContain("#c, #k");
  expect(prompt).toContain("propose an amend");
  expect(prompt).toContain("denied");
});
