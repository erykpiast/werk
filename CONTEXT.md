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
- **Feature module** — everything one feature needs (rules, event types, queries, views),
  behind one public interface, so that it can be removed whole (see `#how-arch-features`).
- **Core** — the program that runs every feature and serves the core interface, plus the
  **core features** that always ship with it and cannot be removed. Every other feature is a
  **plug-in feature** (see `#how-arch-core`). Being core says what ships; it does not rename a
  feature's events (a core feature still writes `map:add`, not `core:add`).
- **Port** — an interface that werk owns, naming what werk needs from one kind of external
  technology. An **adapter** implements a port for one technology (see `#how-arch-ports`).
- **Harness** — the agent program that runs a session: Claude Code, Codex, OpenCode, or one
  of werk's own. It answers "which program" (see `#how-arch-harness`).
- **Runner** — the place where a process runs: this machine, another computer, GitHub
  Actions, the cloud. It answers "where", apart from the harness (see `#how-arch-runner`).
- **Actor** — who did an operation: a person, or an agent acting for a person
  (see `#how-arch-identity`).
- **Core interface** — the commands, queries and event stream of all feature modules. Every
  client calls only this (see `#how-arch-headless`).
- **Headless client** — the client logic with no drawing: client state, view models,
  optimistic updates. A **renderer** (web, desktop, mobile) only draws what it gives
  (see `#how-arch-client`).
- **Pipeline worker** — the build pipeline as a program of its own. A runner places it, and it
  talks to werk only through the core interface (see `#how-arch-pipeline-worker`).
- **Stream** — the ordered events of one feature module, in the one log store
  (see `#how-arch-streams`).
- **Event family** — all event types of one feature, named with that feature's prefix. A
  family retires whole; a feature that changes too much starts a new family
  (see `#how-arch-event-names`).
- **Experimental feature** — a feature marked as a possible dead end. No feature may depend on
  it (see `#how-arch-experimental-leaf`).
- **Registry** — a shared place, such as the verbs or the view tabs, that collects entries
  which features register. It names no feature (see `#how-arch-registry`).
- **Capability** — an optional thing a harness can do, such as subagents or hooks, that its
  adapter declares (see `#how-arch-harness-caps`).
- **Contract suite** — the one test suite of a port that every adapter of that port must
  pass (see `#how-arch-contract`).
