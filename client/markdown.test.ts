import { describe, expect, test } from "bun:test";
import { grammarName, renderInline, renderMarkdown } from "./markdown";

const known = new Set(["what", "ui-render"]);

describe("links", () => {
  test("a javascript link stays as written, with no anchor", () => {
    const html = renderMarkdown("[click](javascript:alert(1))");
    expect(html).toBe("<p>[click](javascript:alert(1))</p>");
    expect(html).not.toContain("<a");
  });

  test("other unsafe schemes and hidden characters stay as written", () => {
    for (const address of [
      "data:text/html,x",
      "//evil.test",
      "/\\evil.test",
      "ftp://x",
      "jav\tascript:x",
    ]) {
      expect(renderMarkdown(`[t](${address})`)).not.toContain("<a");
    }
  });

  test("web, mail, in-site and in-page addresses become anchors", () => {
    expect(renderMarkdown("[a](https://x.test/?q=1&r=2)")).toBe(
      '<p><a href="https://x.test/?q=1&amp;r=2" rel="noopener noreferrer" target="_blank">a</a></p>',
    );
    expect(renderMarkdown("[a](mailto:x@y.test)")).toContain('href="mailto:x@y.test"');
    expect(renderMarkdown("[a](/card/x)")).toBe('<p><a href="/card/x">a</a></p>');
    expect(renderMarkdown("[a](#frag)")).toBe('<p><a href="#frag">a</a></p>');
  });

  test("an angle-bracket address and a title are read", () => {
    expect(renderMarkdown("[a](<https://x.test/a b>)")).toContain('href="https://x.test/a b"');
    expect(renderMarkdown('[a](https://x.test "title")')).toContain('href="https://x.test"');
  });

  test("brackets without an address, or with an unclosed one, are text", () => {
    expect(renderMarkdown("[a] and [b](c")).toBe("<p>[a] and [b](c</p>");
  });

  test("a card id inside link text does not become a nested anchor", () => {
    const html = renderMarkdown("[#what](/x)", { known });
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  test("raw HTML is escaped", () => {
    expect(renderMarkdown("<script>x</script>")).toBe("<p>&lt;script&gt;x&lt;/script&gt;</p>");
  });
});

describe("fenced code", () => {
  test("a ts fence and a TypeScript fence both colour, with the tag as the label", () => {
    for (const tag of ["ts", "TypeScript"]) {
      const html = renderMarkdown(`\`\`\`${tag}\nconst x: number = 1;\n\`\`\``);
      expect(html).toContain('<span class="tok-keyword">const</span>');
      expect(html).toContain('<span class="tok-number">1</span>');
      expect(html).toContain(`>${tag}</span>`);
      expect(html).toContain("overflow-x:auto");
    }
  });

  test("an unknown tag renders plain in the same box with its label", () => {
    const html = renderMarkdown("```klingon\nconst x = 1;\n```");
    expect(html).toContain('class="code-box"');
    expect(html).toContain(">klingon</span>");
    expect(html).toContain("<code>const x = 1;</code>");
    expect(html).not.toContain("tok-");
  });

  test("a missing tag renders plain in a box with no label", () => {
    const html = renderMarkdown("```\n<b>&</b>\n```");
    expect(html).toContain("<code>&lt;b&gt;&amp;&lt;/b&gt;</code>");
    expect(html).not.toContain("code-tag");
  });

  test("code is never reformatted and the fence indent is removed", () => {
    const html = renderMarkdown("  ```\n  a   =   1\n    b\n  ```");
    expect(html).toContain("a   =   1\n  b");
  });

  test("an unclosed fence still renders", () => {
    const html = renderMarkdown("```py\nprint('x')");
    expect(html).toContain('class="code-box"');
    expect(html).toContain('<span class="tok-string">&#39;x&#39;</span>');
  });

  test("a tilde fence closes only on a tilde fence at least as long", () => {
    const html = renderMarkdown("~~~\n```\n~~\nx\n~~~\nafter");
    expect(html).toContain("```\n~~\nx</code>");
    expect(html).toContain("<p>after</p>");
  });

  test("a card id inside a fence never links", () => {
    expect(renderMarkdown("```\n#what\n```", { known })).not.toContain("<a");
  });

  test("a backtick fence line with a backtick in its info is a paragraph with a code span", () => {
    expect(renderMarkdown("```a`b```")).toContain("<code>");
  });

  test("every grammar colours its own tokens", () => {
    const samples: Record<string, [string, string]> = {
      json: ['{"a": [1, true]}', "tok-prop"],
      sh: ["echo $HOME # note\nif true; then 'x'; fi", "tok-variable"],
      python: ['def f():\n  """doc"""\n  return None', "tok-keyword"],
      css: ["@media x { a { color: #fff; margin: 1px } } /* c */", "tok-prop"],
      html: ['<!-- c --><a href="x">t</a>', "tok-tag"],
      yaml: ["a: true # c\nb: 'x'\nc: 2", "tok-prop"],
      sql: ["SELECT a FROM t -- c\nWHERE b = 'x' AND c = 1", "tok-keyword"],
      go: ["func main() { x := `raw` }", "tok-string"],
      rust: ["fn main() { let x = 1; } // c", "tok-comment"],
      diff: ["@@ -1 +1 @@\n-a\n+b\n c", "tok-hunk"],
      js: ["const t = `a${1}`; /* c */", "tok-comment"],
    };
    for (const [tag, [code, cls]] of Object.entries(samples)) {
      const html = renderMarkdown(`\`\`\`${tag}\n${code}\n\`\`\``);
      expect(html).toContain(cls);
    }
    expect(renderMarkdown("```diff\n-a\n+b\n```")).toContain("tok-deleted");
    expect(renderMarkdown("```diff\n-a\n+b\n```")).toContain("tok-inserted");
  });

  test("highlighting keeps the code text intact", () => {
    const code = 'const a = "x < y"; // z & w';
    const html = renderMarkdown(`\`\`\`js\n${code}\n\`\`\``);
    const text = html
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"');
    expect(text).toContain(code);
  });
});

describe("grammarName", () => {
  test("matches aliases in any letter case and rejects unknown tags", () => {
    expect(grammarName("TypeScript")).toBe("ts");
    expect(grammarName("BASH")).toBe("sh");
    expect(grammarName("klingon")).toBeUndefined();
    expect(grammarName("")).toBeUndefined();
    expect(grammarName("constructor")).toBeUndefined();
  });
});

describe("lists", () => {
  test("a numbered list keeps its count across a blank line", () => {
    const html = renderMarkdown("1. a\n\n2. b");
    expect(html.match(/<ol/g)).toHaveLength(1);
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).toBe("<ol><li>a</li><li>b</li></ol>");
  });

  test("a list starts at its first number", () => {
    expect(renderMarkdown("3. a\n4. b")).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
  });

  test("an indented paragraph belongs to the item above it", () => {
    const html = renderMarkdown("1. a\n\n   more\n\n2. b");
    expect(html.match(/<ol/g)).toHaveLength(1);
    expect(html).toBe("<ol><li><p>a</p><p>more</p></li><li>b</li></ol>");
  });

  test("an unindented line after a blank line ends the list", () => {
    const html = renderMarkdown("1. a\n\nafter\n\n2. b");
    expect(html).toBe('<ol><li>a</li></ol>\n<p>after</p>\n<ol start="2"><li>b</li></ol>');
  });

  test("a bullet list nests and keeps its items", () => {
    const html = renderMarkdown("- a\n  - b\n  - c\n- d");
    expect(html).toBe("<ul><li><p>a</p><ul><li>b</li><li>c</li></ul></li><li>d</li></ul>");
  });

  test("a different marker kind at the same level ends the list", () => {
    expect(renderMarkdown("- a\n1. b")).toBe("<ul><li>a</li></ul>\n<ol><li>b</li></ol>");
    expect(renderMarkdown("- a\n\n1. b")).toBe("<ul><li>a</li></ul>\n<ol><li>b</li></ol>");
  });

  test("a lazy line continues the item, and a heading or fence ends the list", () => {
    expect(renderMarkdown("- a\nb")).toBe("<ul><li>a\nb</li></ul>");
    expect(renderMarkdown("- a\n# h")).toBe("<ul><li>a</li></ul>\n<h1>h</h1>");
  });

  test("trailing blank lines end the list, and an empty item is allowed", () => {
    expect(renderMarkdown("- a\n\n\n")).toBe("<ul><li>a</li></ul>");
    expect(renderMarkdown("-\n- b")).toBe("<ul><li></li><li>b</li></ul>");
  });

  test("a fenced block inside an item keeps its box", () => {
    const html = renderMarkdown("1. a\n\n   ```js\n   let x\n   ```\n2. b");
    expect(html).toContain('<span class="tok-keyword">let</span>');
    expect(html.match(/<li>/g)).toHaveLength(2);
  });

  test("a marker after a wide gap reads the rest as content", () => {
    expect(renderMarkdown("-      x")).toContain("x");
  });

  test("an indented marker at the top level is plain text", () => {
    expect(renderMarkdown("      - x")).toBe("<p>- x</p>");
  });
});

describe("blocks and inline", () => {
  test("headings, quotes, paragraphs and emphasis", () => {
    const html = renderMarkdown("## Title ##\n\n> quoted\n> *more*\n\npara **bold** _it_ x\nnext");
    expect(html).toBe(
      "<h2>Title</h2>\n<blockquote><p>quoted\n<em>more</em></p></blockquote>\n<p>para <strong>bold</strong> <em>it</em> x\nnext</p>",
    );
  });

  test("an empty heading and a paragraph cut by a block", () => {
    expect(renderMarkdown("#")).toBe("<h1></h1>");
    expect(renderMarkdown("a\n```\nb\n```")).toContain("<p>a</p>");
  });

  test("snake_case words and spaced stars are not emphasis", () => {
    expect(renderMarkdown("a_b_c and 2 * 3 * 4")).toBe("<p>a_b_c and 2 * 3 * 4</p>");
  });

  test("code spans, escapes and unmatched backticks", () => {
    expect(renderMarkdown("`a <b>` \\* \\q ``x`y`` ` open")).toBe(
      "<p><code>a &lt;b&gt;</code> * \\q <code>x`y</code> ` open</p>",
    );
    expect(renderMarkdown("`  x  `")).toContain("<code> x </code>");
    expect(renderMarkdown("`a\nb`")).toContain("<code>a b</code>");
  });

  test("Windows line endings work", () => {
    expect(renderMarkdown("a\r\n\r\nb")).toBe("<p>a</p>\n<p>b</p>");
  });
});

describe("card references", () => {
  test("ids link in prose and code spans, and not in headings, fences or without the set", () => {
    const text = "# #what\n\nsee #what. and ui-render, `#what`, `run ui-render`, see what";
    const html = renderMarkdown(text, { known });
    expect(html).toContain("<h1>#what</h1>");
    expect(html.match(/class="ref"/g)).toHaveLength(3);
    expect(html).toContain("<code>run ui-render</code>");
    expect(html).toContain("see what</p>");
    expect(renderMarkdown(text)).not.toContain('class="ref"');
  });

  test("a reference inside emphasis links", () => {
    expect(renderMarkdown("**#what**", { known })).toContain("<strong><a");
  });

  test("the address function is used", () => {
    expect(renderMarkdown("#what", { known, href: (id) => `#/${id}` })).toContain('href="#/what"');
  });
});

describe("renderInline", () => {
  test("shows links as their text, with no block wrapper", () => {
    expect(renderInline("a **b** [c](https://x.test)\nd")).toBe("a <strong>b</strong> c d");
  });

  test("keeps an unsafe link as written and links known ids", () => {
    expect(renderInline("[c](javascript:x) #what", { known })).toContain("[c](javascript:x)");
    expect(renderInline("#what", { known })).toContain('class="ref"');
  });
});
