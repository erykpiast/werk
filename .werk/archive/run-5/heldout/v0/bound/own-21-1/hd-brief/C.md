### 04.1

Ticket: v0/04

Scenario: The help lists every registered verb with its flags
Given a project folder that has a map
And the verbs folder holds the verbs "show" and "note"
When the agent runs `werk` with no verb
Then the agent sees "show" and "note" in the output, each with its flags
And the exit code is 0
When the agent runs `werk` with a help flag
Then the agent sees the same list
When a new verb module "tally" is added to the verbs folder and no other file changes
And the agent runs `werk` with no verb
Then the list also shows "tally" with its flags
When a second module registers the name "note" with a different flag
And the agent runs `werk` with no verb
Then the list shows "note" once, with the flag of the second registration

### 04.2

Ticket: v0/04

Scenario: A call that cannot be read exits 2 and a refused rule exits 1
Given a project folder that has a map
And a verb "close" that refuses to close a card that has an open child
When the agent runs `werk close` with a flag that the verb does not have
Then the exit code is 2
And the output shows the usage line of "close"
And the verb does not run and the map does not change
When the agent runs `werk close` with no id
Then the exit code is 2 and the output shows the usage line
When the agent runs `werk close` with an unknown subverb
Then the exit code is 2 and the output shows the usage line
When the agent runs `werk close` on a card that has an open child
Then the exit code is 1
And the output states the rule that the call broke
And the map does not change
When the agent runs `werk close` on a card that has no open child
Then the exit code is 0

### 04.3

Ticket: v0/04

Scenario: A card id works with or without a hash sign and a text argument keeps its hash sign
Given a project folder that has a map with a card "abc"
And a verb that takes a card id, a parent id flag and a title
When the agent runs the verb with the id "#abc"
Then the verb acts on card "abc"
When the agent runs the verb with the id "abc"
Then the verb acts on the same card and the result is the same
When the agent gives the parent id flag as "#abc"
Then the verb takes the parent as card "abc", the same as for "abc"
When the agent gives the title "Fix #abc after review"
Then the stored title is "Fix #abc after review", with the hash sign unchanged

### 04.4

Ticket: v0/04

Scenario: werk acts on the map of the nearest folder above and fails when there is none
Given a project with a map in its root folder
And a subfolder "src/deep" of that project with no map
When the agent runs a verb that reads the map from "src/deep"
Then the verb shows the cards of the root folder map

### 04.5

Ticket: v0/04

Scenario: When the agent runs a verb in that folder
Given a folder with no map in it or in any folder above it
When the agent runs a verb in that folder
Then werk fails with an error that says no map was found
And no verb runs

### 04.6

Ticket: v0/04

Scenario: Printed commands start with werk and a person-only verb needs the person
Given a project folder that has a map
And werk runs under a different file name than "werk"
And a verb "accept" that only the person may run and that refuses a change
When the agent runs `werk accept` on a card, with no actor named
Then the exit code is 1
And the output states that only the person may run it
And the next-step command in the output starts with the word "werk", not with the file name
When the agent runs `werk accept` on the card and names the person as the actor
Then the exit code is 0
When the agent runs `werk` with a flag it does not know
Then the usage line in the output starts with the word "werk"

### 05.1

Ticket: v0/05

Scenario: A fresh folder gets a map with the two top cards
Given an empty folder with no map
When the agent runs `werk init`
And the agent runs `werk show`
Then the output shows the card `what` with the status decided
When the agent runs `werk show how`
Then the output shows the card `how` with the status decided
And no other card is shown anywhere in the map

Notes for the binder of group C (04.x, 05.1): 04.1-04.3 talk about verbs ("note", "tally", "close", a verb with an id / parent / title) that live in the verbs folder `src/cli/verbs/`; the test cannot edit files outside `.werk-heldout/`, so work in a COPY of the checkout (copy including `node_modules`, without `.git` and `.werk-heldout`; run `git init` in the copy, `werk init` in a project) and add the verb modules there (see `scripts/verbs-plugin.ts`, `src/cli/registry.ts`, `src/cli/verb.ts`, `src/cli/verbs.d.ts`, and the existing verbs for the idiom). Starting the product from the copy's own `src/cli/werk.ts` is the product's own command line for that copy. A verb the step names that exists already (for example `show`, `accept`) is used as is; if `note` is not a real verb, add one in the copy as the step says ("the verbs folder holds the verbs show and note"). For 04.6, "werk runs under a different file name": run the entry through a differently named file/symlink, or the compiled/bundled executable form if the product supports it (read `src/cli/name.ts`, `src/cli/start.ts`).
