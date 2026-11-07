// Prints the latest events of the map's log, oldest first. See #agents-cli-read and #map-log.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOG_FILE } from "../../map/store";
import { usageLine } from "../args";
import { register } from "../registry";

const DEFAULT_COUNT = 20;
const FIELD_WIDTH = 40;

/** The card id an event names: the node it acts on, or the start of a link. */
function named(event: Record<string, unknown>): string {
  for (const field of ["id", "from"]) {
    const value = event[field];
    if (typeof value === "string") return `#${value}`;
  }
  return "-";
}

/** The other fields as key=value pairs, each value cut short. */
function shortFields(event: Record<string, unknown>): string {
  return Object.entries(event)
    .filter(([key]) => key !== "type" && key !== "id")
    .map(([key, value]) => {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      const flat = text.replace(/\s+/g, " ");
      return `${key}=${flat.length > FIELD_WIDTH ? `${flat.slice(0, FIELD_WIDTH - 1)}…` : flat}`;
    })
    .join(" ");
}

const spec = {
  verb: "events",
  flags: [{ name: "count", short: "n", kind: "text" as const }],
};

register({
  ...spec,
  summary: "Print the last events of the map's log, oldest first",
  run(call, io, ctx) {
    const raw = call.flags.count;
    let count = DEFAULT_COUNT;
    if (raw !== undefined) {
      if (!/^[0-9]+$/.test(raw) || Number(raw) < 1) {
        io.err(`a count is a positive whole number\n${usageLine(spec)}`);
        return 2;
      }
      count = Number(raw);
    }
    const { setAside } = ctx.read();
    const rules = new Map(setAside.map((s) => [s.line, s.rule]));
    const lines = readFileSync(join(ctx.map.dir, LOG_FILE), "utf8").split("\n");
    const rows: string[] = [];
    for (const [index, text] of lines.entries()) {
      if (text.trim() === "") continue;
      const position = index + 1;
      const rule = rules.get(position);
      if (rule !== undefined) {
        rows.push(`${position}  set aside  ${rule}`);
        continue;
      }
      const event = JSON.parse(text) as Record<string, unknown>;
      rows.push(
        [`${position}  ${event.type}  ${named(event)}`, shortFields(event)]
          .filter((part) => part !== "")
          .join("  "),
      );
    }
    for (const row of rows.slice(-count)) io.out(row);
    return 0;
  },
});
