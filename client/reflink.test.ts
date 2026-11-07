import { describe, expect, test } from "bun:test";
import { codeRef, escapeHtml, linkRefs, refLink, splitRefs } from "./reflink";

const known = new Set(["what", "ui-render", "how-test-fake:opt0", "a-b"]);
const link = (id: string) => refLink(id);

describe("splitRefs", () => {
  test("a hashed known id links and the full stop stays text", () => {
    expect(splitRefs("#what.", known)).toEqual([{ id: "what" }, { text: "." }]);
  });

  test("a bare word without hyphen or colon does not link", () => {
    expect(splitRefs("see what", known)).toEqual([{ text: "see what" }]);
  });

  test("a bare id with a hyphen or colon links", () => {
    expect(splitRefs("see ui-render now", known)).toEqual([
      { text: "see " },
      { id: "ui-render" },
      { text: " now" },
    ]);
    expect(splitRefs("how-test-fake:opt0", known)).toEqual([{ id: "how-test-fake:opt0" }]);
  });

  test("an id outside the known set is plain text", () => {
    expect(splitRefs("#nope and nope-x", known)).toEqual([{ text: "#nope and nope-x" }]);
  });

  test("trailing full stops, colons, underscores and hyphens drop one at a time", () => {
    expect(splitRefs("ui-render:-_.", known)).toEqual([{ id: "ui-render" }, { text: ":-_." }]);
    expect(splitRefs("#what--", known)).toEqual([{ id: "what" }, { text: "--" }]);
  });

  test("a trailing mark that is not droppable keeps the token plain", () => {
    expect(splitRefs("#what.x", known)).toEqual([{ text: "#what.x" }]);
  });

  test("a bare id that drops to a single word does not link", () => {
    expect(splitRefs("what-", known)).toEqual([{ text: "what-" }]);
  });

  test("a character before the reference keeps it text", () => {
    for (const before of ["x", "/", "#", "-", ":", "&"]) {
      const text = `${before}#what`;
      expect(splitRefs(text, known).some((part) => "id" in part)).toBe(false);
    }
    expect(splitRefs("a/ui-render", known).some((part) => "id" in part)).toBe(false);
    expect(splitRefs("(#what)", known)).toEqual([{ text: "(" }, { id: "what" }, { text: ")" }]);
  });

  test("a URL fragment never links", () => {
    expect(splitRefs("https://x.test/page#what", known).some((part) => "id" in part)).toBe(false);
  });

  test("text with no ids comes back whole, and empty text gives nothing", () => {
    expect(splitRefs("plain", known)).toEqual([{ text: "plain" }]);
    expect(splitRefs("", known)).toEqual([]);
  });
});

describe("codeRef", () => {
  test("a span that holds only an id links, with or without a hash", () => {
    expect(codeRef("#what", known)).toBe("what");
    expect(codeRef(" ui-render ", known)).toBe("ui-render");
  });

  test("a bare single word, a command and an unknown id stay code", () => {
    expect(codeRef("what", known)).toBeUndefined();
    expect(codeRef("werk show ui-render", known)).toBeUndefined();
    expect(codeRef("#nope", known)).toBeUndefined();
    expect(codeRef("", known)).toBeUndefined();
  });
});

describe("refLink", () => {
  test("shows the id with a hash in monospace and escapes the address", () => {
    expect(refLink("what", (id) => `/c?a=${id}&b`)).toBe(
      '<a class="ref" href="/c?a=what&amp;b"><code>#what</code></a>',
    );
  });

  test("the default address encodes the id", () => {
    expect(link("how-test-fake:opt0")).toContain('href="/card/how-test-fake%3Aopt0"');
  });
});

describe("linkRefs", () => {
  test("links prose and escapes the rest", () => {
    expect(linkRefs("a <b> #what.", known)).toBe(`a &lt;b&gt; ${link("what")}.`);
  });

  test("a code span links only when it holds just an id", () => {
    expect(linkRefs("`ui-render` and `werk show ui-render`", known)).toBe(
      `${link("ui-render")} and <code>werk show ui-render</code>`,
    );
  });

  test("fenced blocks and headings never link", () => {
    const text = "# #what\n```\n#what\n```\n~~~\nui-render\n~~~\n#what";
    const html = linkRefs(text, known);
    expect(html.split("\n")).toEqual([
      "# #what",
      "```",
      "#what",
      "```",
      "~~~",
      "ui-render",
      "~~~",
      link("what"),
    ]);
  });

  test("a shorter or different closing fence does not end the block", () => {
    const html = linkRefs("````\n```\n#what\n````\n#what", known);
    expect(html.split("\n").slice(2)).toEqual(["#what", "````", link("what")]);
    const tilde = linkRefs("```\n~~~\n#what\n```", known);
    expect(tilde).not.toContain("<a");
  });

  test("uses the address function that is passed", () => {
    expect(linkRefs("#what", known, (id) => `#/${id}`)).toContain('href="#/what"');
  });
});

describe("escapeHtml", () => {
  test("escapes the five special characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
