// Records one builder decision on the board. See #agents-cli-decide, #build-agent-decisions and
// #build-decision-card. A decision also closes the obligation of the build it comes from.
import { openBoard } from "../../board/store";
import { type ArgSpec, normalizeId, usageLine } from "../args";
import { type Context, Refused, register } from "../registry";

const DASH = " — ";

/** An option or basis line is "<label> — <reason>"; a line with no dash is a label alone. */
function splitLine(line: string): { label: string; why: string } {
  const at = line.indexOf(DASH);
  if (at === -1) return { label: line.trim(), why: "" };
  return { label: line.slice(0, at).trim(), why: line.slice(at + DASH.length).trim() };
}

const lines = (value: string | undefined): string[] =>
  (value ?? "").split("\n").filter((line) => line.trim() !== "");

/** The real card the map holds under this id, or the refusal. */
function realCard(ctx: Context, id: string): void {
  const node = ctx.map.read().map.nodes.get(id);
  if (node?.kind !== "card" || node.ghost) throw new Refused(`#${id} is not a card of the map`);
}

const spec: ArgSpec = {
  verb: "decide",
  positionals: [{ name: "ticket", kind: "id" }],
  flags: [
    { name: "question", kind: "text", required: true },
    { name: "option", kind: "text", repeatable: true },
    { name: "chosen", kind: "text", required: true },
    { name: "rule", kind: "text", required: true },
    { name: "why", kind: "text", required: true },
    { name: "review", kind: "text", required: true },
    { name: "card", kind: "id", required: true, repeatable: true },
    { name: "basis", kind: "text", repeatable: true },
    { name: "unchallenged", kind: "text" },
  ],
};

register({
  ...spec,
  summary: "Record one builder decision with its review condition and basis",
  async run(call, io, ctx) {
    const ticket = call.positionals.ticket as string;
    const { question, chosen, rule, why, review } = call.flags as Record<
      "question" | "chosen" | "rule" | "why" | "review",
      string
    >;
    const blank = ["question", "chosen", "rule", "why", "review"].filter(
      (name) => (call.flags[name] ?? "").trim() === "",
    );
    const cards = lines(call.flags.card).map(normalizeId);
    if (blank.length > 0 || cards.length === 0) {
      const missing = [...blank, ...(cards.length === 0 ? ["card"] : [])];
      io.err(`empty flag --${missing.join(", --")}\n${usageLine(spec)}`);
      return 2;
    }

    // The options are the labelled lines; the chosen label joins them when none of them has it.
    const options = lines(call.flags.option).map(splitLine);
    let place = options.findIndex((option) => option.label === chosen.trim());
    if (place === -1) {
      options.push({ label: chosen.trim(), why: "" });
      place = options.length - 1;
    }

    const unchallenged = (call.flags.unchallenged ?? "").trim();
    if (options.length < 2 && unchallenged === "") {
      throw new Refused(
        `a decision with one option needs a second --option, or a statement that none was weighed: --unchallenged "<why no other option was weighed>"`,
      );
    }

    const [refines, ...rest] = cards as [string, ...string[]];
    const reasons = new Map<string, string>();
    for (const line of lines(call.flags.basis)) {
      const { label, why: reason } = splitLine(line);
      const id = normalizeId(label);
      if (!rest.includes(id))
        throw new Refused(`the basis line for #${id} names a card that no --card cites`);
      if (reason === "") throw new Refused(`the basis line for #${id} gives no reason`);
      reasons.set(id, reason);
    }
    for (const id of rest) {
      if (!reasons.has(id)) {
        throw new Refused(
          `#${id} needs a basis line: --basis "${id}${DASH}<what the choice takes from it>"`,
        );
      }
    }
    for (const id of cards) realCard(ctx, id);

    const build = process.env.WERK_BUILD;
    const board = await openBoard(ctx.map.dir);
    board.write([
      {
        type: "decision_recorded",
        id: ticket,
        build: build === "" ? undefined : build,
        question,
        options,
        chosen: place,
        rule,
        why,
        review,
        ...(unchallenged === "" ? {} : { unchallenged }),
        refines,
        basis: rest.map((card) => ({ card, why: reasons.get(card) as string })),
        actor: call.actor,
      },
    ]);
    // A decision closes the obligation of its build, unless an earlier decision already did.
    const obligation = build ? ctx.map.read().map.obligations?.[`build-${build}`] : undefined;
    if (build && obligation && !obligation.closed) {
      ctx.map.write([{ type: "obligation_closed", id: `build-${build}`, how: "decided", cards }]);
    }
    io.out(`${board.read().board.decisions?.at(-1)?.id ?? ticket} is recorded on the board`);
    return 0;
  },
});
