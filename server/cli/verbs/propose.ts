// Stages one pending change on a real card. See #agents-cli-propose, #map-proposal and #map-proposal-reason.
// The body change is a list of operations on the blocks of the old body; a link reason is one flag
// per depends_on target, written --why-<target>.
import type { Event } from "../../map/fold";
import { Refused, register } from "../registry";

const LINK_PREFIX = "why-";

register({
  verb: "propose",
  summary: "Stage a change of a real card's words, who decides, a waiver or a link reason",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "title", kind: "text" },
    { name: "why", kind: "text" },
    { name: "ops", kind: "text" },
    { name: "who", kind: "text" },
    { name: "no-basis", kind: "text", optionalValue: true },
    { name: "unchallenged", kind: "text", optionalValue: true },
  ],
  flagPrefix: LINK_PREFIX,
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const { flags } = call;
    const event: Event = { type: "proposed", id };
    for (const [flag, field] of [
      ["title", "title"],
      ["why", "why"],
      ["who", "who"],
      ["no-basis", "no_basis"],
      ["unchallenged", "unchallenged"],
    ] as const) {
      const value = flags[flag];
      if (value === undefined) continue;
      if ((flag === "no-basis" || flag === "unchallenged") && value.trim() === "") {
        throw new Refused(
          `--${flag} needs its reason as a value: werk propose ${id} --${flag} "<why>"`,
        );
      }
      event[field] = value;
    }
    if (flags.ops !== undefined) {
      try {
        event.ops = JSON.parse(flags.ops);
      } catch {
        throw new Refused(
          `--ops is a JSON list: --ops '[{"tag":"kept","old":"..."},{"tag":"elaborated","old":"...","new":"..."},{"tag":"new","new":"..."},{"tag":"removed","old":"..."}]'`,
        );
      }
    }
    const links: Record<string, string> = {};
    for (const [name, value] of Object.entries(flags)) {
      if (name.startsWith(LINK_PREFIX) && name !== LINK_PREFIX) {
        links[name.slice(LINK_PREFIX.length)] = value;
      }
    }
    if (Object.keys(links).length > 0) event.links = links;
    ctx.read();
    ctx.map.write([event]);
    io.out(`#${id} change is proposed: it waits for the person to accept or discard it`);
    return 0;
  },
});
