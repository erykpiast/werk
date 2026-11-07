// Links card ids in text to their cards. See #ui-reflink.
// The caller passes the set of ids the map can open now, ghosts included.

export type HrefOf = (id: string) => string;

export type Segment = { text: string } | { id: string };

const defaultHref: HrefOf = (id) => `/card/${encodeURIComponent(id)}`;

/** A reference starts at `#` or at a token start; this matches the longest id-shaped run. */
const TOKEN = /(#?)([A-Za-z0-9_][A-Za-z0-9_:.-]*)/g;
/** A character before a reference that makes it part of a longer token. */
const BLOCKS_START = /[\w/#\-:&]/;
const TRAILING = /[.:_-]$/;
const BARE_OK = /[-:]/;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The anchor for one id: always `#id` in monospace, whatever form the text had. */
export function refLink(id: string, href: HrefOf = defaultHref): string {
  return `<a class="ref" href="${escapeHtml(href(id))}"><code>#${escapeHtml(id)}</code></a>`;
}

/** The known id that a run names, dropping trailing `.`, `:`, `_` and `-` one at a time. */
function resolve(run: string, hashed: boolean, known: ReadonlySet<string>): string | undefined {
  let id = run;
  while (id !== "") {
    if (known.has(id) && (hashed || BARE_OK.test(id))) return id;
    if (!TRAILING.test(id)) return undefined;
    id = id.slice(0, -1);
  }
  return undefined;
}

/** Splits prose into plain text and known ids. Joining the segments gives the text back. */
export function splitRefs(text: string, known: ReadonlySet<string>): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  const push = (end: number) => {
    if (end > last) out.push({ text: text.slice(last, end) });
  };
  for (const match of text.matchAll(TOKEN)) {
    const hash = match[1] ?? "";
    const run = match[2] ?? "";
    const start = match.index;
    const before = start === 0 ? "" : text.charAt(start - 1);
    if (before !== "" && BLOCKS_START.test(before)) continue;
    const id = resolve(run, hash !== "", known);
    if (id === undefined) continue;
    push(start);
    out.push({ id });
    last = start + hash.length + id.length;
  }
  push(text.length);
  return out;
}

/** The id that a code span names, when the span holds only an id. */
export function codeRef(code: string, known: ReadonlySet<string>): string | undefined {
  const text = code.trim();
  const hashed = text.startsWith("#");
  const id = hashed ? text.slice(1) : text;
  if (!known.has(id) || !/^[A-Za-z0-9_][A-Za-z0-9_:.-]*$/.test(id)) return undefined;
  return hashed || BARE_OK.test(id) ? id : undefined;
}

function linkLine(line: string, known: ReadonlySet<string>, href: HrefOf): string {
  let out = "";
  let last = 0;
  const prose = (text: string) =>
    splitRefs(text, known)
      .map((part) => ("id" in part ? refLink(part.id, href) : escapeHtml(part.text)))
      .join("");
  for (const span of line.matchAll(/(`+)(.+?)\1(?!`)/g)) {
    out += prose(line.slice(last, span.index));
    const id = codeRef(span[2] ?? "", known);
    out += id === undefined ? `<code>${escapeHtml(span[2] ?? "")}</code>` : refLink(id, href);
    last = span.index + span[0].length;
  }
  return out + prose(line.slice(last));
}

/**
 * Plain text to HTML with its card ids linked. Fenced blocks and heading lines stay plain;
 * a code span links only when it holds just an id.
 */
export function linkRefs(
  text: string,
  known: ReadonlySet<string>,
  href: HrefOf = defaultHref,
): string {
  let fence: string | undefined;
  return text
    .split("\n")
    .map((line) => {
      const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence !== undefined) {
        if (opener?.startsWith(fence.charAt(0)) && opener.length >= fence.length) fence = undefined;
        return escapeHtml(line);
      }
      if (opener !== undefined) {
        fence = opener;
        return escapeHtml(line);
      }
      if (/^ {0,3}#{1,6}(\s|$)/.test(line)) return escapeHtml(line);
      return linkLine(line, known, href);
    })
    .join("\n");
}
