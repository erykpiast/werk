### 08.1

Ticket: v0/08

Scenario: A bare card under a decided parent is refused three facts, then decided after the fixes
Given a map with a decided root card
And a new card "We charge per seat" that is a child of the root and has a title and a body only
When the agent runs `werk status` on the card with the status decided
Then the command exits with code 1
And the refusal lists three missing facts in this order: who decides, option, kill criterion
And the refusal does not list the basis fact, because the decided root counts as the basis
And each entry shows a fix command with the id of the card filled in
And the card is still not decided
When the agent runs the three printed fix commands
And the agent runs `werk status` on the card with the status decided again
Then the command exits with code 0
And `werk show` on the card shows the status decided

### 08.2

Ticket: v0/08

Scenario: A card decided by me needs no option
Given a map with a decided root card
And a card that is a child of the root
And the card has who decides set to me
And the card has a kill criterion of the form revisit at any time
And the card has no option
When the agent runs `werk status` on the card with the status decided
Then the command exits with code 0
And `werk show` on the card shows the status decided

### 08.3

Ticket: v0/08

Scenario: A waiver of the option fact needs a reason, and the reason shows on the card
Given a decided root card
And a card under the root with who decides set to you and a kill criterion on record
And the card has no option
When the agent runs `werk status` on the card with the status decided
Then the refusal lists the option fact as missing and prints its fix command
When the agent states that no option was weighed, with no reason
Then the command is refused
And the card has no waiver
When the agent states that no option was weighed, with the reason "Only one vendor supports this region"
And the agent runs `werk status` on the card with the status decided
Then the command exits with code 0
And `werk show` on the card prints the reason "Only one vendor supports this region"

### 08.4

Ticket: v0/08

Scenario: Kill criteria are refused without their words and print in recorded order
Given an open card under a decided root card
When the agent records a kill criterion of the form metric with a source, a metric, a window and a minimum sample, but no threshold
Then the command is refused and names the missing threshold
And `werk show` on the card lists no kill criterion
When the agent records a kill criterion of the form manual test with the text "Author runs a pricing test with ten customers"
And the agent records a second kill criterion of the form metric with all five words
And the agent records the state of the second criterion as fired with `werk kill-state`
Then `werk show` on the card lists the manual test as criterion 1 and the metric as criterion 2
And criterion 2 shows the state fired

### 08.5

Ticket: v0/08

Scenario: A ghost with held basis and option links can be decided
Given a decided root card
And a ghost card whose proposed parent is the root
And the ghost has a held depends_on link to a decided card, with a reason
And the ghost has a held link to an option
And the ghost has who decides set to you and a kill criterion on record
When the agent runs `werk status` on the ghost with the status decided
Then the command exits with code 0
And `werk show` on the ghost shows the status decided

### 09.1

Ticket: v0/09

Scenario: Reopening a card marks only the next hop, and a later link carries no mark
Given a map where card B depends on card A, card C depends on B, and card K refines B
And A, B, C and K are decided
When I run `werk reopen A --why "Charging moves to usage"` with no reason
And I run `werk show B`
Then B reads stale
And the trace on B says it comes from A, invalidated, with today's date, the text "Charging moves to usage", and the reason on the link from B to A
And C and K carry no mark
When I add a new card N that depends on A with a reason
And I run `werk show N`
Then N carries no mark
And `werk stale` lists B as stale and lists N as waiting on A
When I try to decide N
Then the decision fails and names A as the basis N waits on

### 09.3

Ticket: v0/09

Scenario: A confirm that leaves out an older link is refused and prints the full command
Given a map where B depends on A, and D is a decided card
And C depends on B and on D, each link with a reason
And A, B, C and D are decided
When I amend B with a new sentence and the person accepts it
Then C reads stale with the trace "amended" and the new sentence
When I run `werk rederive C --confirm B`
Then the command is refused
And the refusal names the link from C to D with its reason
And the refusal prints the full command that lists both B and D
When I run the printed command
Then C has no stale mark
And `werk stale` says nothing is marked

### 09.4

Ticket: v0/09

Scenario: Stale cards list in fix order, and a confirm fails while the basis does not hold
Given a map where B depends on A, C depends on B, and all three are decided
And I reopen A as rejected with a reason typed after `--why`
And B is amended, which marks C stale as well
When I run `werk stale`
Then B is listed before C
And each entry shows the kind, the id and the title, then the origin, the reason and the date
When I run `werk rederive C --confirm B`
Then the command fails because B is still stale
And C keeps its stale mark
When I decide A again, confirm B with A, and confirm C with B
Then `werk stale` says nothing is marked

### 10.1

Ticket: v0/10

Scenario: Accepting a body change on a decided card amends it and marks the next hop
Given a decided card Q with who decides set to me, a parent that is decided, and a kill criterion
And a card D that depends on Q and is decided
And Q has a body with two blocks
When an agent runs `werk propose Q` with operations that keep the first block and elaborate the second block
And the person runs `werk accept Q --actor you`
Then Q is still decided
And `werk show Q` prints the new body with no pending change
And D is stale with the trace "amended" and the sentence of the proposal
And Q has no stale mark

### 10.2

Ticket: v0/10

Scenario: A proposal that leaves out a current block is refused
Given a decided card Q whose body has three blocks separated by blank lines
When an agent runs `werk propose Q` with operations that cover only the first and the second block
Then the command exits with code 1
And the output prints the third block as the block at risk
And `werk show Q` shows no pending change
And the body of Q is unchanged

### 10.3

Ticket: v0/10

Scenario: The pending change shows as one inline diff and a discard drops it
Given an open card P with a body of two blocks
And an agent proposed a change that elaborates the first block and removes the second block
When the person runs `werk show P`
Then the output shows the first block with the old words in `[- -]` and the new words in `{+ +}`
And the output shows the second block fully inside `[- -]`
And the output does not print the old body and the new body as two separate copies
When the person runs `werk discard P`
And the person runs `werk show P`
Then the title, the why and the body of P are the same as before the proposal
And no pending change shows

### 10.4

Ticket: v0/10

Scenario: An old text that quotes no real block is shown as a removal plus an addition
Given a card P with a body of one block "Charge per seat."
And the other blocks of P are all covered
When an agent runs `werk propose P` with an elaborated operation whose old text is "Charge per user." and whose new text is "Charge per active seat."
And the person runs `werk show P`
Then the output shows the block "Charge per seat." as removed in `[- -]`
And the output shows "Charge per active seat." as added in `{+ +}`
And the output does not show the new text as an elaboration of the real block

### 10.5

Ticket: v0/10

Scenario: An amend or a free change that removes a required fact is refused
Given a decided card Q whose who decides is you, with one option O and a kill criterion
When the person removes the option O from Q
Then the change is refused and the output says Q would have no option
And Q still has O
When an agent proposes a new title for a decided card R that has no kill criterion
And the person accepts it
Then the accept is refused and the output names the missing kill criterion
And R keeps its old title and stays decided

Notes for the binder of group E (08.x, 09.x, 10.x): the verbs and flags come from `werk` with no args and `src/cli/verbs/*.ts` (`status`, `kill`, `reopen`, `rederive`, `stale`, `propose`, `accept`, `discard`, `show`, `edit`, `add`, `link`, `unlink`, `remove`). The person-only verbs need `--actor you`. Note that `kill-state` in 08.4 is a verb name in the step; check whether it exists (it may be missing: `kill.ts` might have a different spelling or flag): if the capability to record a criterion's state is truly missing from the CLI, report "fail" (own ticket v0/08), unless a listed unbuilt ticket owns it. Where the step says "removes the option O" (10.5) find the product's way (a remove of the option node, or `unlink`/`edit`), reading `removal.ts` and `rules.ts`. `werk propose` takes operations as JSON/flags: read `src/cli/verbs/propose.ts` and `src/map/diff.ts`.
