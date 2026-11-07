import { expect, test } from "bun:test";
import { findColours, isPaletteClass, isThemeFile, report, scan } from "./colour-check";

const values = (text: string, file = "a.tsx") => findColours(file, text).map((f) => f.value);

test("a hex value of three to eight digits is found, with its line", () => {
  const found = findColours(
    "a.css",
    "a { color: #fff; }\n\nb { color: #1a2b3c; x: #1a2b3c4d; y: #abcd }",
  );
  expect(found.map((f) => [f.line, f.value])).toEqual([
    [1, "#fff"],
    [3, "#1a2b3c"],
    [3, "#1a2b3c4d"],
    [3, "#abcd"],
  ]);
});

test("a card id, an entity and a longer word are not a hex value", () => {
  expect(values("see #how-ui-bar and #map-log, &#39; and #abcdefg and a#fff")).toEqual([]);
});

test("a colour function call is found", () => {
  expect(values("x: rgb(1 2 3); y: rgba(0,0,0,.5); hsl(0 0% 0%); z: oklch(0.5 0 0)")).toEqual([
    "rgb(",
    "rgba(",
    "hsl(",
    "oklch(",
  ]);
});

test("a function whose name only ends like a colour call is not found", () => {
  expect(values("const f = myrgb(1); var(--rgb)")).toEqual([]);
});

test("a Tailwind class that names a palette colour is found, with its variants and opacity", () => {
  expect(
    values(
      'className="bg-neutral-100 hover:text-red-500 border-t-blue-200 bg-black/50 text-white"',
    ),
  ).toEqual(["bg-neutral-100", "text-red-500", "border-t-blue-200", "bg-black/50", "text-white"]);
});

test("a role class is not found", () => {
  expect(
    values('className="bg-surface text-muted border-border bg-status-open text-sm border-t px-2"'),
  ).toEqual([]);
});

test("values on one line come in the order they stand", () => {
  expect(values('bg-neutral-100 "#fff" rgb(1 2 3)')).toEqual(["bg-neutral-100", "#fff", "rgb("]);
});

test("the theme file holds colour values without a finding", () => {
  expect(isThemeFile("client/theme.css")).toBe(true);
  expect(isThemeFile("theme.css")).toBe(true);
  expect(isThemeFile("client/index.css")).toBe(false);
  expect(findColours("client/theme.css", "a { color: #fff; b: rgb(1 2 3) }")).toEqual([]);
});

test("isPaletteClass tells a palette class from a role class", () => {
  expect(isPaletteClass("bg-neutral-100")).toBe(true);
  expect(isPaletteClass("dark:hover:bg-neutral-100")).toBe(true);
  expect(isPaletteClass("bg-surface")).toBe(false);
  expect(isPaletteClass("p-2")).toBe(false);
});

test("scan joins the findings of every file, and report prints one line each", () => {
  const findings = scan([
    { path: "a.css", text: "x: #fff" },
    { path: "client/theme.css", text: "x: #000" },
    { path: "b.tsx", text: "ok\nbg-neutral-100" },
  ]);
  expect(report(findings)).toEqual({
    lines: ["a.css:1  #fff", "b.tsx:2  bg-neutral-100"],
    code: 1,
  });
});

test("report exits zero when there is no finding", () => {
  expect(report([])).toEqual({ lines: [], code: 0 });
});
