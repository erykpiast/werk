### 06.1

Ticket: v0/06

Scenario: A depends_on link needs a reason, and a new reason replaces the old one
Given a map where card A1 and card B1 are real cards in different subtrees
When the agent links A1 to B1 with type depends_on and gives no why
Then the command exits with status 1 and says a depends_on link needs a why
And the log has no new event
When the agent links A1 to B1 with type depends_on and the why "A1 places its labels on the grid that B1 defines."
And the agent links A1 to B1 again with type depends_on and the why "A1 reuses the grid spacing that B1 defines."
And the agent shows A1
Then the depends_on section lists B1 with only the reason "A1 reuses the grid spacing that B1 defines."
And the first reason does not appear

### 06.2

Ticket: v0/06

Scenario: A depends_on link along the card's own branch is refused
Given a real card A with a real child A1
When the agent links A1 to A with type depends_on and a why
Then the command is refused and says the target is an ancestor, so the refines link already states it
When the agent links A to A1 with type depends_on and a why
Then the command is refused and says the target is a descendant
When the agent links A1 to A1 with type depends_on and a why
Then the command is refused and says a card cannot depend on itself
And showing A and A1 lists no depends_on link

### 06.3

Ticket: v0/06

Scenario: A link on a ghost is held until the ghost is accepted, and an option takes only alternative_to
Given a real decided card X and a real card Y
And the agent has proposed a ghost card G under X
When the agent links G to Y with type depends_on and the why "G takes the seat count that Y defines."
Then the command prints the link as held
And showing G lists the link to Y with its reason and a held mark
When the person accepts G
And the agent shows G
Then the link to Y is listed without a held mark
When the agent adds an option O
And the agent links O to X with type refines
Then the command is refused and says an option has exactly one link, alternative_to
When the agent links O to X with type alternative_to
Then showing X lists O under its alternatives

### 06.4

Ticket: v0/06

Scenario: Retitle and edit refuse on ghosts and decided cards, and work on open cards
Given a ghost card G, a decided card D, and an open card P
When the agent retitles G to "New title"
Then the command is refused and says to discard G and propose it again
When the agent retitles D to "New title"
Then the command is refused and names the proposal operation that stages the change
When the agent retitles P to "Seats are counted each month"
Then the command succeeds and showing P prints the new title
When the agent edits P with a new body and also sets who to "you"
Then the command is refused because one call writes one event
And showing P still prints the old body
When the agent edits P with only a new body
Then the command succeeds and showing P prints the new body

### 06.5

Ticket: v0/06

Scenario: A bare waiver flag is refused, and unlink and move change the links
Given an open card P under the root
When the agent edits P with the unchallenged flag and no value
Then the command is refused and prints the form that takes a reason
And the log has no new event
When the agent edits P with the unchallenged flag and the reason "No other option was weighed."
Then the command succeeds and showing P prints that reason

### 06.6

Ticket: v0/06

Scenario: When the agent unlinks A1 from B1 with type depends_on
Given a real card A1 that depends on a real card B1 with a why, and a real card A
When the agent unlinks A1 from B1 with type depends_on
Then showing A1 lists no link to B1
And the log still holds the earlier link event

### 06.7

Ticket: v0/06

Scenario: When the agent moves A1 under B1
Given A1 depends on B1 again, and B1 is a root-level card
When the agent moves A1 under B1
Then the move succeeds and A1 sits under B1
And showing A1 lists no depends_on link to B1

### 07.1

Ticket: v0/07

Scenario: Accepting a card commits its ghost parent, option and source, and leaves a ghost dependency alone
Given the map has a real card "Pricing"
And an agent has proposed a ghost card "Charge per seat" under a ghost card "Billing model", and "Billing model" refines "Pricing"
And "Charge per seat" has a ghost option "Charge per order", a ghost source "Pricing survey", and a ghost card "Invoice shows seats" that it depends on
When the person runs `werk accept` for "Charge per seat" with `--actor you`
Then the command succeeds
And "Billing model" and "Charge per seat" are real in the map
And "Charge per order" and "Pricing survey" are real
And "Charge per seat" shows "Pricing survey" as its proof
And "Invoice shows seats" is still a ghost
And "Pricing" is unchanged

### 07.2

Ticket: v0/07

Scenario: Discarding a card keeps a source that another ghost card still cites, and a later accept makes it real
Given an agent has proposed a ghost card C "We charge per seat" with a ghost excerpt quoted for it
And C cites a ghost source "Churn study" that no other card cites
And C cites a ghost source S "Pricing survey"
And a second ghost card D "The invoice shows the seat count" also cites S
When the person runs `werk discard` for C
Then C, its excerpt and "Churn study" leave the map
And S is still in the map as a ghost
And D is still in the map as a ghost and still cites S
When the person runs `werk accept` for D with `--actor you`
Then D and S are both real
And D shows S as its proof

### 07.3

Ticket: v0/07

Scenario: Discarding a ghost never drops a real node
Given the map has a real card "Pricing" and a real source "Market report" that "Pricing" cites
And an agent has proposed a ghost card "Charge per seat" under "Pricing" that also cites "Market report"
When the person runs `werk discard` for "Charge per seat"
Then "Charge per seat" leaves the map
And "Pricing" and "Market report" are still real
And "Pricing" still shows "Market report" as its proof

### 07.4

Ticket: v0/07

Scenario: Accepting without the person as actor is refused
Given an agent has proposed a ghost card "Charge per seat"
When the person runs `werk accept` for "Charge per seat" without `--actor you`
Then the command exits with code 1
And "Charge per seat" is still a ghost in the map
And the map has no new events

### 07.5

Ticket: v0/07

Scenario: A note survives a discard and the inbox labels it as about earlier words
Given an agent has proposed a ghost card X "Export is its own command"
When the person runs `werk say` on X with "Say what the export writes."
Then the thread of X shows that note
When the agent discards X
And the agent proposes X again as "Export writes every order as one file"
Then the thread of X shows the note, then a marker where the new words begin
And `werk inbox` lists the note with its card and log position
And `werk inbox` labels the note as written about earlier words
When the person runs `werk say` on X with "Good, name the file."
Then the thread of X shows the first note, the marker, then the new note
And `werk inbox` lists the new note without the earlier-words label

Notes for the binder of group D (06.x, 07.x): the product's own verbs and their flags come from `werk` with no args and `src/cli/verbs/*.ts`. The person-only verbs (`accept`, `remove`, `restore`, `discard`, `say` ...) need `--actor you`; read each verb's source. A ghost excerpt (07.2) can be made only by `werk quote` (see `src/cli/verbs/quote.ts`, `src/chat/*`): it needs a conversation log under the per-project chat folder; read how `src/chat/log-file.ts` and the existing tests lay it out. Where a step says "the agent proposes a ghost card" the command is `werk add` (an agent's add makes a ghost); read `add.ts`. Where the step wording and the product's wording for a message differ slightly, check the meaning, not exact words, unless the step quotes the words in double quotes.
