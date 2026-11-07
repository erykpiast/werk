import { expect, test } from "bun:test";
import { buildMap } from "../../test/map-build";
import { markedLine, markedReason, renderBodyDiff } from "./diff";

const map = buildMap();

test("only the changed words of a line are marked", () => {
  expect(markedLine("a quick fox", "a slow fox")).toBe(
    'a <del data-change="removed" class="text-mark-removal line-through">quick</del><ins data-change="added" class="bg-mark-proposed-bg no-underline">slow</ins> fox',
  );
  expect(markedLine("same", "same")).toBe("same");
});

test("the text of a mark is escaped", () => {
  expect(markedLine("a", "<b>")).toContain("&lt;b&gt;");
});

test("a new reason shows the old one struck and the new one marked", () => {
  expect(markedReason("old", "new")).toBe(
    '<del data-change="removed" class="text-mark-removal line-through">old</del><ins data-change="added" class="bg-mark-proposed-bg no-underline">new</ins>',
  );
  expect(markedReason("", "new")).toBe(
    '<ins data-change="added" class="bg-mark-proposed-bg no-underline">new</ins>',
  );
});

test("each block of the body keeps its kind: kept plain, new blue, removed struck", () => {
  const html = renderBodyDiff(map, [
    { tag: "kept", old: "stays" },
    { tag: "new", new: "fresh" },
    { tag: "removed", old: "gone\nsecond" },
  ]);
  expect(html).toContain('data-block="kept"');
  expect(html).toContain("<p>stays</p>");
  expect(html).toContain(
    'data-block="added"><div data-part="diff-line"><ins data-change="added" class="bg-mark-proposed-bg no-underline inline-block">fresh',
  );
  expect(html).toContain(
    '<del data-change="removed" class="text-mark-removal line-through">gone</del>',
  );
  expect(html).toContain(
    '<del data-change="removed" class="text-mark-removal line-through">second</del>',
  );
});

test("an elaborated block marks only the changed words", () => {
  const html = renderBodyDiff(map, [{ tag: "elaborated", old: "one two", new: "one three" }]);
  expect(html).toContain(
    'one <del data-change="removed" class="text-mark-removal line-through">two</del><ins data-change="added" class="bg-mark-proposed-bg no-underline">three</ins>',
  );
});

test("list items pair up one by one, so one added item is marked alone", () => {
  const html = renderBodyDiff(map, [{ tag: "elaborated", old: "- a\n- b", new: "- a\n- b\n- c" }]);
  expect(html).not.toContain("<del");
  expect(html).toContain(
    '<ins data-change="added" class="bg-mark-proposed-bg no-underline">- c</ins>',
  );
});

test("a paragraph that becomes a list shows the old block removed and the new block added", () => {
  const html = renderBodyDiff(map, [{ tag: "elaborated", old: "plain", new: "- a\n- b" }]);
  expect(html).toContain(
    '<del data-change="removed" class="text-mark-removal line-through">plain</del>',
  );
  expect(html).toContain(
    '<ins data-change="added" class="bg-mark-proposed-bg no-underline">- a</ins>',
  );
});

test("a list that loses an item marks that item removed", () => {
  const html = renderBodyDiff(map, [{ tag: "elaborated", old: "- a\n- b", new: "- a" }]);
  expect(html).toContain(
    '<del data-change="removed" class="text-mark-removal line-through">- b</del>',
  );
});
