// Changes the words, the decider or a waiver of a card, one event per call. See #agents-cli-write.
import type { Event } from "../../map/fold";
import { Refused, register } from "../registry";

/** The waiver flags, as flag name then the decide fact that the waiver covers. */
const WAIVERS: [flag: string, fact: string][] = [
  ["no-basis", "basis"],
  ["unchallenged", "option"],
];

register({
  verb: "edit",
  summary: "Change the body or the why, or set who decides, or waive a fact: one change per call",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "body", kind: "text" },
    { name: "why", kind: "text" },
    { name: "who", kind: "text" },
    { name: "no-basis", kind: "text", optionalValue: true },
    { name: "unchallenged", kind: "text", optionalValue: true },
  ],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const { flags } = call;
    for (const [flag] of WAIVERS) {
      if (flags[flag] !== undefined && flags[flag].trim() === "") {
        throw new Refused(
          `--${flag} needs its reason as a value: werk edit ${id} --${flag} "<why>"`,
        );
      }
    }
    const words = ["body", "why"].filter((f) => flags[f] !== undefined);
    const waivers = WAIVERS.filter(([flag]) => flags[flag] !== undefined);
    const groups = (words.length > 0 ? 1 : 0) + (flags.who !== undefined ? 1 : 0) + waivers.length;
    if (groups === 0) {
      throw new Refused("an edit needs one of --body, --why, --who, --no-basis, --unchallenged");
    }
    if (groups > 1) {
      throw new Refused(
        "one call writes one event: change the words, set who decides, or set one waiver, each in its own call",
      );
    }
    let event: Event;
    if (words.length > 0) {
      event = { type: "edited", id };
      for (const f of words) event[f] = flags[f];
    } else if (flags.who !== undefined) {
      event = { type: "who_set", id, who: flags.who };
    } else {
      const [flag, fact] = waivers[0] as [string, string];
      event = { type: "waived", id, fact, reason: flags[flag] };
    }
    ctx.map.write([event]);
    io.out(`#${id} is edited`);
    return 0;
  },
});
