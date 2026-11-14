# Context

> Entry point for this project's domain language.
> Read this first. It is a map + glossary — not a spec, plan, or scratchpad.

## Format

- **Glossary:** inline below (single-file mode)

## Glossary

- **Contract check** — a hard gate inside `src/cli.ts` itself. It refuses a command when a
  required fact is missing (e.g. `add` with no `--who`, no `depends_on` edge). It must live
  in the CLI, not in a Claude Code hook, because a hook is harness-specific and cannot ship
  with the product (see `#product`, `#pr-logic`).
- **Soft nag** — a reminder, not a gate. It flags that a turn may have settled something
  without a log entry, but never blocks. It belongs in a Claude Code hook, since judging
  "did this turn settle something" needs reading conversation content, which no deterministic
  check can do.
- **UI principle** — a rule for the look of every screen, at any content, width and theme,
  written so that a program or a reader can check it. Not a layout for one screen: that is a
  product choice on the screen's own card (see `#how-ui-bar`).
- **Colour role** — a named colour, such as muted text or the decided status, with one value
  in the light theme and one in the dark theme. A screen names a role, never a colour value
  (see `#how-ui-colour-roles`).
- **Visual reference** — one named product whose density, type and colour use the client's
  look starts from, where the principles and the cards leave the look open (see `#how-ui-ref`).
