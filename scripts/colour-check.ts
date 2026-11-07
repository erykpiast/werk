// The pure logic of the colour check: finds each colour value written outside the theme file.
// See #how-ui-colour-roles. The file walk and the output live in colour-scan.ts.

export type Finding = { file: string; line: number; value: string };

/** The one file that may hold colour values: the component set's theme. */
export const THEME_FILE = "theme.css";

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITY =
  "bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|shadow|placeholder";

const HEX = /(?<![\w&#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const CALL = /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb|color-mix)\(/g;
const PALETTE_CLASS = new RegExp(
  `(?<![\\w-])(?:${UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:/\\d+)?(?![\\w-])`,
  "g",
);

/** True for the theme file, wherever its folder is. */
export function isThemeFile(path: string): boolean {
  return path.split("/").pop() === THEME_FILE;
}

/** True for a Tailwind class that names a palette colour instead of a role. */
export function isPaletteClass(token: string): boolean {
  return new RegExp(`^(?:${PALETTE_CLASS.source})$`).test(token.split(":").pop() ?? "");
}

/** Every colour value in one file's text, in line order. The theme file has none. */
export function findColours(file: string, text: string): Finding[] {
  if (isThemeFile(file)) return [];
  const found: Finding[] = [];
  text.split("\n").forEach((source, index) => {
    const values: { at: number; value: string }[] = [];
    for (const pattern of [HEX, CALL, PALETTE_CLASS]) {
      for (const match of source.matchAll(pattern)) {
        values.push({ at: match.index, value: match[0] });
      }
    }
    values.sort((a, b) => a.at - b.at);
    for (const { value } of values) found.push({ file, line: index + 1, value });
  });
  return found;
}

/** The findings of a set of files, in the order the files come. */
export function scan(files: { path: string; text: string }[]): Finding[] {
  return files.flatMap((file) => findColours(file.path, file.text));
}

/** One line per finding, and the exit code: non-zero when there is any finding. */
export function report(findings: Finding[]): { lines: string[]; code: number } {
  return {
    lines: findings.map((f) => `${f.file}:${f.line}  ${f.value}`),
    code: findings.length === 0 ? 0 : 1,
  };
}
