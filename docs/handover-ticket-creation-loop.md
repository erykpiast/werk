# Handover: tighten the ticket creation loop

Goal of the next session: make the plan step produce thin end-to-end tickets, and give the
ticket writer feedback when its output is wrong. Today the checks run once, after the writer
has finished, and nothing goes back to the writer.

State on 2026-10-28, after the v0 reset:

- The old run is archived in `.werk/archive/run-4/` (board, specs, tickets, held-out steps).
- The board is empty. Its only event is the target repository, `werk-v0`.
- `werk-v0` `main` is the empty tree `c17af39`. The old tip is the tag `prototype-run-4`.
- The map has no proposed cards. #v0-order is removed on purpose, to see whether the planner
  finds a better order itself.
- Held-out code fixes of this session are in `docs/v0-run-notes-2026-10-28.md`. They are not
  committed.

## How tickets are made today

`src/plan.ts` runs two headless agents in order, then plain code.

1. **Spec writer.** It reads the subtree and every card it links, in full. It gets an index of
   all other cards. It writes one spec file with a template (problem, solution, user stories,
   decisions, testing decisions).
2. **Ticket writer.** It reads the spec and the same cards. Its prompt (`TICKET_CONTRACT`)
   asks for tracer bullets: "a narrow but complete path through every layer the change
   touches", "a finished ticket can be shown working on its own", one fresh context window
   per ticket, prefactoring first. It decides `blocked_by` and `touches` itself.
3. **Checks, then the board.** Code runs the checks once (#plan-ticket-checks). A ticket that
   fails an own check does not go on the board. A failed set check is reported and the plan
   exits with an error. There is no second round with the writer.

Checks that exist (`src/ticket.ts`):

- Own checks, per file: title, shape, size (4000 characters), what-to-build, acceptance,
  no-file-paths, make-targets, touches.
- Set checks, over all tickets: every card cited, every story delivered, blocked_by valid.

No check looks at the slice shape or at whether a ticket's behaviour depends on another
ticket's code.

## What went wrong in the v0 plan (evidence)

1. **The plan is layered, not sliced.** Browser tickets stack: v0/14 renderer, v0/15 server
   read interface, v0/16 page shell, v0/17 card page, v0/18 header, v0/19 accept. The pipeline
   is one ticket per stage: v0/30 to v0/41 (plan, build, grade, retry cap, overseer, run,
   held-out, merge loop). The single executable is last (v0/46). No early ticket takes one
   card through plan, build and merge.
2. **Steps cross ticket borders.** Held-out steps are end-to-end user paths. Step 07.2
   (inline diff in `werk show`) needs v0/09. v0/07 does not list v0/09 as a blocker. 14 steps
   ended as not run for this reason (#val-heldout-unbuilt). The binder agent runs again for
   them after every merge, at a cost each time.
3. **Blockers follow code, not behaviour.** The prompt tells the writer to add a blocker for
   "code it builds on". A ticket whose acceptance criteria use another ticket's operation has
   no matching blocker.
4. **Ticket 01 filed many follow-ups.** v0/47 to v0/54 and v0/64 are follow-ups for steps of
   v0/01. Several came from a bound test that was not able to run (see the run notes). A ticket
   that sets up tooling has steps that run the whole check suite, so every later merge can
   turn it red.
5. **34 tickets were held by `cited-changed`.** Cards they cite were removed or reworded after
   the plan. Only a plan that keeps the ticket clears the hold.
6. **Cause of the layered shape is partly a card.** The prompt says "hold to decided cards".
   #v0-order said "build a part before the part that calls it". The writer followed it. A
   reword was proposed and not accepted. The card was removed.

## Directions to weigh (not decided, no card written)

1. **Feedback round to the writer.** After the own and set checks, send each failure back to
   the same writer session (or a fresh one with the failures quoted) for a fixed number of
   rounds. Today a size or path failure drops a ticket, and the plan ends in error.
   Alternative: keep one round and fail loudly.
2. **A slice-shape check.** Options:
   - A required header line, for example a demo line: what a person does and sees when the
     ticket is done. A program check tests that the line exists and names a user action. It
     cannot judge quality.
   - A review agent that reads all tickets and answers per ticket: does it cross every layer
     it touches, and can a person see it work alone? It is a judgement, not a check
     (#pipe-check-layers: a check is a command with an exit code).
3. **A blocker check on behaviour.** A review agent compares each ticket's acceptance
   criteria with the other tickets' "what to build" and lists the operations it uses that
   another ticket builds. The program then requires a blocker for each. This moves the
   #val-heldout-unbuilt problem from run time to plan time.
4. **A walking-skeleton rule.** The first tickets must cross every layer once: one card added
   by an agent, shown in the browser, planned, built as a trivial ticket, merged. The
   executable and CI come early, not last. This needs a planner prompt rule, and a check that
   the first ticket has no blockers and touches more than one named layer. The layers are
   not defined yet, so the check needs a decision about them.
5. **Re-plan only, no cited-changed hold.** A plan that keeps a ticket clears the hold. This
   may need no change; test it on the next plan.

## Open questions for the user

- Is a feedback round an agent step, or only plain code that re-runs the writer?
- Who defines "layer" for the slice check: the map (a card), or the planner per plan?
- Should the held-out set run for a ticket whose blockers do not cover its steps, or should it
  wait? This touches #val-heldout-unbuilt.
- How many rounds, and what stops a plan that never converges (cost cap)?

## How to start

1. Plan v0 again and read the first ten tickets: `node src/cli.ts plan v0`. Check whether the
   removal of #v0-order changes the order. This costs agent spend: ask first.
2. Read `src/plan.ts` (`TICKET_CONTRACT`, the checks block after the writer) and
   `src/ticket.ts` (`checkTicket`, `checkTicketSet`).
3. Read the cards #plan-ticket, #plan-ticket-checks, #plan-ticket-set-checks,
   #val-heldout-unbuilt and #pipe-check-layers. Use `node src/cli.ts show <id>`.
4. Frame each decision as a card with at least two options before any code
   (`prompts/agent.md`: "Frame a decision before choosing its parent").
5. Tests: `CI=true bun test src/plan.test.ts src/ticket.test.ts src/plan-tickets.test.ts`.
   Agent calls in tests use the fake agent (`src/testing/fixture.ts`).

## Cost notes

- The last run cost $3.83 for three stuck passes. A binder session costs about $0.50 to $1.
- The full v0 plan is one spec call and one ticket call on about 340 cards. It is the first
  place to measure before adding rounds.
