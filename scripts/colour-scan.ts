// Runs the colour check on folders: bun scripts/colour-scan.ts [folder ...]
// With no folder it reads the client source and the server's view code. Test files are skipped.
// The logic lives in colour-check.ts; this file only reads files and prints.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { report, scan } from "./colour-check";

const root = join(import.meta.dirname, "..");
const given = process.argv.length > 2;
const folders = given ? process.argv.slice(2) : ["client", "server/view"];
const SOURCE = /\.(?:tsx?|css|html)$/;
const TEST = /\.test\.tsx?$/;

const files = folders.flatMap((folder) => {
  const base = resolve(given ? process.cwd() : root, folder);
  return readdirSync(base, { recursive: true, encoding: "utf8" })
    .filter((name) => SOURCE.test(name) && !TEST.test(name))
    .sort()
    .map((name) => {
      return { path: join(folder, name), text: readFileSync(join(base, name), "utf8") };
    });
});

const { lines, code } = report(scan(files));
for (const line of lines) console.log(line);
process.exit(code);
