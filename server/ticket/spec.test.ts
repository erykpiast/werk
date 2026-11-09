import { expect, test } from "bun:test";
import { specStories } from "./spec";

test("reads the numbered items under the user stories heading", () => {
  const spec =
    "# Spec\n\n## User stories\n\n1. As a x\n2. As a y\n10) As a z\n\n## Other\n\n3. not a story\n";
  expect(specStories(spec)).toEqual([1, 2, 10]);
});

test("a spec with no stories heading cannot be read", () => {
  expect(specStories("# Spec\n\n1. item\n")).toBeUndefined();
});
