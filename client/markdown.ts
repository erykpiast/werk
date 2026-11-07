// Renders card and chat Markdown to safe HTML. See #ui-render and #ui-reflink.
// Raw HTML in the source is escaped. A link is an anchor only for a safe address.

import { codeRef, escapeHtml, type HrefOf, refLink, splitRefs } from "./reflink";

export type RenderOptions = {
  /** Ids the map can open now. Without it, no card id links. */
  known?: ReadonlySet<string>;
  href?: HrefOf;
};

type Ctx = RenderOptions & { plainLinks: boolean };

// ---- code highlighting ----

type Rule = [cls: string, re: RegExp];
type Grammar = { rules: Rule[]; keywords?: Set<string>; fold?: boolean };

const words = (text: string) => new Set(text.split(" "));
const sticky = (source: string, flags = "") => new RegExp(source, `y${flags}`);

const DQ = String.raw`"(?:\\.|[^"\\\n])*"?`;
const SQ = String.raw`'(?:\\.|[^'\\\n])*'?`;
const NUM = String.raw`\b(?:0[xX][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b`;
const WORD = String.raw`[A-Za-z_$][\w$]*`;
const BLOCK = String.raw`/\*[\s\S]*?(?:\*/|$)`;

const jsKeywords = words(
  "break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return super switch this throw try typeof var void while with yield async await static get set from as true false null undefined",
);
const tsKeywords = new Set([
  ...jsKeywords,
  ...words(
    "interface type enum implements namespace declare abstract readonly private public protected keyof infer is satisfies unknown never any string number boolean",
  ),
]);

function clike(keywords: Set<string>, extraString = ""): Grammar {
  return {
    keywords,
    rules: [
      ["comment", sticky(String.raw`//[^\n]*|${BLOCK}`)],
      ["string", sticky(`${DQ}|${SQ}${extraString}`)],
      ["number", sticky(NUM)],
      ["word", sticky(WORD)],
    ],
  };
}

const jsLike = (keywords: Set<string>) => clike(keywords, "|`(?:\\\\.|[^`\\\\])*`?");

const GRAMMARS: Record<string, Grammar> = {
  js: jsLike(jsKeywords),
  ts: jsLike(tsKeywords),
  go: clike(
    words(
      "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil",
    ),
    "|`[^`]*`?",
  ),
  rust: clike(
    words(
      "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while",
    ),
  ),
  json: {
    keywords: words("true false null"),
    rules: [
      ["prop", sticky(String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)`)],
      ["string", sticky(DQ)],
      ["number", sticky(String.raw`-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?`)],
      ["word", sticky(String.raw`[A-Za-z]+`)],
    ],
  },
  sh: {
    keywords: words(
      "if then else elif fi for while until do done case esac function in export local return",
    ),
    rules: [
      ["comment", sticky(String.raw`#[^\n]*`)],
      ["string", sticky(`${DQ}|${SQ}`)],
      ["variable", sticky(String.raw`\$(?:\{[^}\n]*\}|[A-Za-z_]\w*|[@#?*$!0-9])`)],
      ["word", sticky(String.raw`[A-Za-z_][\w-]*`)],
    ],
  },
  py: {
    keywords: words(
      "and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return try while with yield True False",
    ),
    rules: [
      ["comment", sticky(String.raw`#[^\n]*`)],
      ["string", sticky(String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${DQ}|${SQ}`)],
      ["number", sticky(NUM)],
      ["word", sticky(String.raw`[A-Za-z_]\w*`)],
    ],
  },
  css: {
    rules: [
      ["comment", sticky(BLOCK)],
      ["string", sticky(`${DQ}|${SQ}`)],
      ["keyword", sticky(String.raw`@[\w-]+`)],
      ["prop", sticky(String.raw`[\w-]+(?=\s*:)`)],
      ["number", sticky(String.raw`#[\da-fA-F]{3,8}\b|\d*\.?\d+(?:px|em|rem|%|vh|vw|s|ms)?`)],
    ],
  },
  markup: {
    rules: [
      ["comment", sticky(String.raw`<!--[\s\S]*?(?:-->|$)`)],
      ["tag", sticky(String.raw`</?[A-Za-z][\w:-]*|/?>`)],
      ["string", sticky(`${DQ}|${SQ}`)],
      ["prop", sticky(String.raw`[\w:-]+(?==)`)],
    ],
  },
  yaml: {
    keywords: words("true false null yes no"),
    rules: [
      ["comment", sticky(String.raw`#[^\n]*`)],
      ["prop", sticky(String.raw`[\w.-]+(?=\s*:(?:\s|$))`)],
      ["string", sticky(`${DQ}|${SQ}`)],
      ["number", sticky(NUM)],
      ["word", sticky(String.raw`[A-Za-z_][\w-]*`)],
    ],
  },
  sql: {
    fold: true,
    keywords: words(
      "select from where insert into values update set delete create table drop alter add join left right inner outer on group by order having limit offset as and or not null is in like distinct union primary key foreign references index",
    ),
    rules: [
      ["comment", sticky(String.raw`--[^\n]*|${BLOCK}`)],
      ["string", sticky(SQ)],
      ["number", sticky(NUM)],
      ["word", sticky(String.raw`[A-Za-z_]\w*`)],
    ],
  },
  diff: {
    rules: [
      ["hunk", sticky(String.raw`^@@[^\n]*`, "m")],
      ["inserted", sticky(String.raw`^\+[^\n]*`, "m")],
      ["deleted", sticky(String.raw`^-[^\n]*`, "m")],
    ],
  },
};

const ALIASES: Record<string, string> = {
  js: "js",
  javascript: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  node: "js",
  ts: "ts",
  typescript: "ts",
  tsx: "ts",
  mts: "ts",
  cts: "ts",
  json: "json",
  jsonc: "json",
  json5: "json",
  sh: "sh",
  bash: "sh",
  shell: "sh",
  zsh: "sh",
  fish: "sh",
  console: "sh",
  shellscript: "sh",
  py: "py",
  python: "py",
  python3: "py",
  css: "css",
  scss: "css",
  less: "css",
  html: "markup",
  xml: "markup",
  svg: "markup",
  xhtml: "markup",
  yaml: "yaml",
  yml: "yaml",
  sql: "sql",
  pgsql: "sql",
  postgresql: "sql",
  mysql: "sql",
  sqlite: "sql",
  go: "go",
  golang: "go",
  rust: "rust",
  rs: "rust",
  diff: "diff",
  patch: "diff",
};

/** The grammar name for a fence tag in any letter case, or undefined when there is none. */
export function grammarName(tag: string): string | undefined {
  const name = ALIASES[tag.toLowerCase()];
  return name !== undefined && name in GRAMMARS ? name : undefined;
}

/** Wraps each token of the code in a span with a `tok-` class. The code text is unchanged. */
function highlight(code: string, grammar: Grammar): string {
  let out = "";
  let plain = "";
  const flush = () => {
    out += escapeHtml(plain);
    plain = "";
  };
  let pos = 0;
  scan: while (pos < code.length) {
    for (const [name, re] of grammar.rules) {
      re.lastIndex = pos;
      const hit = re.exec(code);
      if (hit === null || hit[0] === "") continue;
      const text = hit[0];
      const cls =
        name === "word"
          ? grammar.keywords?.has(grammar.fold ? text.toLowerCase() : text)
            ? "keyword"
            : undefined
          : name;
      pos += text.length;
      if (cls === undefined) {
        plain += text;
      } else {
        flush();
        out += `<span class="tok-${cls}">${escapeHtml(text)}</span>`;
      }
      continue scan;
    }
    plain += code.charAt(pos);
    pos += 1;
  }
  flush();
  return out;
}

function codeBox(tag: string, code: string): string {
  const name = grammarName(tag);
  const body = name === undefined ? escapeHtml(code) : highlight(code, GRAMMARS[name] as Grammar);
  const label =
    tag === ""
      ? ""
      : `<span class="code-tag" style="position:absolute;top:0;right:0.5em;font-size:0.75em;opacity:0.7">${escapeHtml(tag)}</span>`;
  const cls = name === undefined ? "" : ` class="language-${name}"`;
  return `<div class="code-box" style="position:relative">${label}<pre style="overflow-x:auto"><code${cls}>${body}</code></pre></div>`;
}

// ---- inline ----

const SAFE_ADDRESS = /^(?:https?:\/\/|mailto:|\/(?![/\\])|#)/i;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters hide a scheme
const CONTROL = /[\u0000-\u001f\u007f]/;

function isSafeAddress(address: string): boolean {
  return SAFE_ADDRESS.test(address) && !CONTROL.test(address);
}

/** The index of the bracket that closes the one before `from`, or -1. */
function closing(src: string, from: number, open: string, close: string): number {
  let depth = 1;
  for (let i = from; i < src.length; i++) {
    const c = src.charAt(i);
    if (c === "\\") i++;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

/** The address of a link destination such as `https://x "title"` or `<https://x>`. */
function destination(raw: string): string {
  const text = raw.trim();
  if (text.startsWith("<")) {
    const end = text.indexOf(">");
    if (end > 0) return text.slice(1, end);
  }
  return text.split(/\s/)[0] ?? "";
}

function proseHtml(text: string, ctx: Ctx, refs: boolean): string {
  if (!refs || ctx.known === undefined) return escapeHtml(text);
  const known = ctx.known;
  return splitRefs(text, known)
    .map((part) => ("id" in part ? refLink(part.id, ctx.href) : escapeHtml(part.text)))
    .join("");
}

function inline(src: string, ctx: Ctx, refs: boolean): string {
  let out = "";
  let buf = "";
  const flush = () => {
    out += proseHtml(buf, ctx, refs);
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    const next = src.charAt(i + 1);

    if (c === "\\" && /[!-/:-@[-`{-~]/.test(next)) {
      flush();
      out += escapeHtml(next);
      i += 2;
      continue;
    }

    if (c === "`") {
      const run = /^`+/.exec(src.slice(i))?.[0] ?? "`";
      const close = new RegExp(`(?<!\`)${run}(?!\`)`).exec(src.slice(i + run.length));
      if (close !== null) {
        flush();
        let code = src.slice(i + run.length, i + run.length + close.index).replace(/\n/g, " ");
        if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1);
        const id = refs && ctx.known !== undefined ? codeRef(code, ctx.known) : undefined;
        out += id === undefined ? `<code>${escapeHtml(code)}</code>` : refLink(id, ctx.href);
        i += run.length + close.index + run.length;
        continue;
      }
      buf += run;
      i += run.length;
      continue;
    }

    if (c === "[") {
      const end = closing(src, i + 1, "[", "]");
      if (end > 0 && src.charAt(end + 1) === "(") {
        const stop = closing(src, end + 2, "(", ")");
        if (stop > 0) {
          flush();
          const label = src.slice(i + 1, end);
          const address = destination(src.slice(end + 2, stop));
          if (isSafeAddress(address)) {
            const text = inline(label, ctx, false);
            if (ctx.plainLinks) out += text;
            else {
              const external = /^(?:https?:|mailto:)/i.test(address);
              const attrs = external ? ' rel="noopener noreferrer" target="_blank"' : "";
              out += `<a href="${escapeHtml(address)}"${attrs}>${text}</a>`;
            }
          } else {
            out += escapeHtml(src.slice(i, stop + 1));
          }
          i = stop + 1;
          continue;
        }
      }
    }

    if (c === "*" || c === "_") {
      const mark = next === c ? c + c : c;
      const from = i + mark.length;
      const to = src.indexOf(mark, from);
      const body = to > from ? src.slice(from, to) : "";
      const wordBefore = /\w/.test(src.charAt(i - 1));
      const wordAfter = /\w/.test(src.charAt(to + mark.length));
      const bounded = c === "*" || (!wordBefore && !wordAfter);
      if (body !== "" && body === body.trim() && bounded) {
        flush();
        const tag = mark.length === 2 ? "strong" : "em";
        out += `<${tag}>${inline(body, ctx, refs)}</${tag}>`;
        i = to + mark.length;
        continue;
      }
    }

    buf += c;
    i += 1;
  }
  flush();
  return out;
}

// ---- blocks ----

type Marker = { indent: number; ordered: boolean; number: number; offset: number; content: string };

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const QUOTE = /^ {0,3}>/;

function marker(line: string): Marker | undefined {
  const hit = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/.exec(line);
  if (hit === null) return undefined;
  const indent = (hit[1] ?? "").length;
  const mark = hit[2] ?? "";
  const gap = (hit[3] ?? "").length;
  const content = hit[4] ?? "";
  const spaces = content === "" ? 1 : gap > 4 ? 1 : gap;
  return {
    indent,
    ordered: /\d/.test(mark),
    number: Number.parseInt(mark, 10),
    offset: indent + mark.length + spaces,
    content: gap > 4 ? `${" ".repeat(gap - 1)}${content}` : content,
  };
}

const indentOf = (line: string) => line.length - line.trimStart().length;
const stripIndent = (line: string, width: number) => line.slice(Math.min(width, indentOf(line)));

function startsBlock(line: string): boolean {
  const fence = FENCE.exec(line);
  if (fence !== null && !(fence[2]?.startsWith("`") && (fence[3] ?? "").includes("`"))) return true;
  return (
    HEADING.test(line) || QUOTE.test(line) || (indentOf(line) < 4 && marker(line) !== undefined)
  );
}

function renderList(lines: string[], from: number, ctx: Ctx): [html: string, next: number] {
  const first = marker(lines[from] as string) as Marker;
  const items: string[][] = [];
  let current: Marker = first;
  let body: string[] = [first.content];
  items.push(body);
  let i = from + 1;
  const sibling = (m: Marker | undefined): m is Marker =>
    m !== undefined && m.indent < current.offset && m.indent >= first.indent;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim() === "") {
      let j = i;
      while (j < lines.length && (lines[j] as string).trim() === "") j++;
      if (j === lines.length) break;
      const ahead = lines[j] as string;
      const m = marker(ahead);
      const continues = sibling(m)
        ? m.ordered === first.ordered
        : indentOf(ahead) >= current.offset;
      if (!continues) break;
      body.push("");
      i++;
      continue;
    }
    const m = marker(line);
    if (sibling(m)) {
      if (m.ordered !== first.ordered) break;
      current = m;
      body = [m.content];
      items.push(body);
    } else if (indentOf(line) >= current.offset) {
      body.push(stripIndent(line, current.offset));
    } else if (startsBlock(line)) {
      break;
    } else {
      body.push(line.trim());
    }
    i++;
  }
  const tag = first.ordered ? "ol" : "ul";
  const startAttr = first.ordered && first.number !== 1 ? ` start="${first.number}"` : "";
  const html = items
    .map((item) => {
      const inner = renderBlocks(item, ctx);
      const only = inner.length === 1 ? /^<p>([\s\S]*)<\/p>$/.exec(inner[0] as string) : null;
      return `<li>${only === null ? inner.join("") : only[1]}</li>`;
    })
    .join("");
  return [`<${tag}${startAttr}>${html}</${tag}>`, i];
}

function renderBlocks(lines: string[], ctx: Ctx): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim() === "") {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence !== null && !(fence[2]?.startsWith("`") && (fence[3] ?? "").includes("`"))) {
      const open = fence[2] as string;
      const width = (fence[1] ?? "").length;
      const tag = (fence[3] ?? "").trim().split(/\s+/)[0] ?? "";
      const code: string[] = [];
      i++;
      while (i < lines.length) {
        const text = lines[i] as string;
        const shut = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(text)?.[1];
        if (shut?.startsWith(open.charAt(0)) && shut.length >= open.length) {
          i++;
          break;
        }
        code.push(stripIndent(text, width));
        i++;
      }
      out.push(codeBox(tag, code.join("\n")));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      const level = (heading[1] as string).length;
      out.push(`<h${level}>${inline(heading[2] ?? "", ctx, false)}</h${level}>`);
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i] as string)) {
        quoted.push((lines[i] as string).replace(/^ {0,3}> ?/, ""));
        i++;
      }
      out.push(`<blockquote>${renderBlocks(quoted, ctx).join("")}</blockquote>`);
      continue;
    }

    if (indentOf(line) < 4 && marker(line) !== undefined) {
      const [html, next] = renderList(lines, i, ctx);
      out.push(html);
      i = next;
      continue;
    }

    const para: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      (lines[i] as string).trim() !== "" &&
      !startsBlock(lines[i] as string)
    ) {
      para.push((lines[i] as string).trim());
      i++;
    }
    out.push(`<p>${inline(para.join("\n"), ctx, true)}</p>`);
  }
  return out;
}

/** Markdown to safe HTML, block by block. */
export function renderMarkdown(text: string, options: RenderOptions = {}): string {
  const ctx: Ctx = { ...options, plainLinks: false };
  return renderBlocks(text.replace(/\r\n?/g, "\n").split("\n"), ctx).join("\n");
}

/** Inline Markdown only, on one line, with each link shown as its text. */
export function renderInline(text: string, options: RenderOptions = {}): string {
  const ctx: Ctx = { ...options, plainLinks: true };
  return inline(text.replace(/\s*\n\s*/g, " ").trim(), ctx, true);
}
