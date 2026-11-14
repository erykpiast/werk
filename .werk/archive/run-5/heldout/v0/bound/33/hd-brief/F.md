### 11.1

Ticket: v0/11

Scenario: Remove a card with its child, then restore both and the waiting link goes live
Given a map with a decided card "L", and a card "S" that has a child "S1"
And L depends on S
When the person runs `werk remove S --actor you`
Then S and S1 leave the map
And `werk removed` lists S and S1
And L stays in the map, and its link to S is not shown as live
When the person runs `werk restore S`
Then S and S1 are back under their old parents
And the link from L to S is live again
And `werk removed` lists nothing

### 11.2

Ticket: v0/11

Scenario: Remove with reparent moves the children up, and restore puts them back
Given a map where card "G" has a child "S", and S has two children "S1" and "S2"
When the person runs `werk remove S --reparent --actor you`
Then S leaves the map
And S1 and S2 now sit directly under G
When the person runs `werk restore S`
Then S is back under G
And S1 and S2 sit under S again
And the map looks the same as before the removal

### 11.3

Ticket: v0/11

Scenario: An agent only proposes a removal, and the person's accept takes the card out
Given a decided card "L" with no children
When an agent runs `werk remove L`
Then L stays in the map and shows a pending removal
And `werk removed` does not list L
When the person runs `werk discard L`
Then L stays in the map with no pending change
When an agent runs `werk remove L` again
And the person runs `werk accept L --actor you`
Then L leaves the map
And `werk removed` lists L
When the person runs `werk restore L`
Then L is back in the map with no pending change

### 11.4

Ticket: v0/11

Scenario: A removed card keeps its id, and every write that names it is refused
Given the person has removed the card "session" with `werk remove session --actor you`
When an agent tries to add a new card with the id "session"
Then the add is refused and the message names `werk restore session`
When an agent tries to link a card to "session"
Then the link is refused and the message names `werk restore session`
When the person runs `werk show session`
Then the command fails and the message names `werk restore session`
And the map has no new event from these refused actions
When the person runs `werk restore session`
Then `werk show session` prints the card with its original words

### 11.5

Ticket: v0/11

Scenario: Refused removals and restores print the rule and change nothing
Given a map with the top card "what", a card "P" that has a child "C", and C has a child "C1"
When the person runs `werk remove what --actor you`
Then the removal is refused and the map is unchanged
When the person removes P with `werk remove P --actor you`
And then runs `werk restore C`
Then the restore is refused and the message names P as the card to restore first
And C and C1 are still out
When the person runs `werk restore P`
Then P, C and C1 are back in the map

### 12.1

Ticket: v0/12

Scenario: A person reads a rollup with no zero counts
Given a map with a card "Product" that has three child cards
And one child is decided, one child is open, and one child is open and stale because a card it depends on was reopened as invalidated
And a proposed child of "Product" that nobody accepted exists as a ghost
When the person runs `werk show` on "Product"
Then the person sees one rollup line that gives the card count for "Product" and its three children
And the line shows the open, decided and stale counts
And the line shows no count of zero, so it has no proto or postponed count
And the ghost is in no count
When the person runs `werk show` on the decided child
Then the person sees the incoming refines row from "Product"
And a rollup line for "Product" prints again after that row
When the person runs `werk show` on the ghost
Then the person sees no rollup line

### 12.2

Ticket: v0/12

Scenario: Unchallenged counts only decided cards that the person decides
Given a card "Pricing" with two decided children
And the first child has who decides set to you and an unchallenged waiver with a written reason
And the second child has who decides set to me and no option
When the person runs `werk show` on "Pricing"
Then the rollup line shows an unchallenged count of 1
And the unchallenged count is not part of the sum of the status counts
When the person changes the second child to who decides you, with the unchallenged waiver
And the person runs `werk show` on "Pricing" again
Then the rollup line shows an unchallenged count of 2

### 12.3

Ticket: v0/12

Scenario: An agent searches the map and finds a card by two terms
Given a map with a decided card "We charge per seat" whose why mentions the invoice
And a decided card "Invoice numbers are sequential" that does not mention seats
And an open card "Seat limits" whose body mentions the invoice
And a removed card and a ghost that both hold the words seat and invoice
When the agent runs `werk search` with no term
Then the agent sees one line for each decided card, with its id and title
And the removed card and the ghost are not in the list
When the agent runs `werk search seat invoice`
Then the agent sees only the cards that hold both terms, in any of title, why, body or an option's why-not
And the open card "Seat limits" is listed, because a search with a term covers all statuses
And each line shows id, status and title
And the cards with only one of the terms, the removed card and the ghost are not listed
When the agent runs `werk search SEAT --under` a subtree that does not hold "We charge per seat"
Then the card "We charge per seat" is not listed

### 12.4

Ticket: v0/12

Scenario: An agent finds only the work it can do now
Given a card "Product" that is open, with children in this order: "Billing" proto, "Login" decided, "Export" open and paused, "Reports" open and stale, "Archive" open and postponed, "Search" decided and then reopened as rejected
When the agent runs `werk find` on "Product"
Then the agent sees "Product" first, then "Billing", then "Search"
And each line shows id, status and title
And "Login", "Export", "Reports" and "Archive" are not listed
When the agent runs `werk find` with an id that is not in the map
Then the agent sees a refusal that names the unknown id
And the agent sees no list of cards
When the agent runs `werk events`
Then the agent sees the last log events, including the reopen of "Search"

### 13.1

Ticket: v0/13

Scenario: A unique quote becomes a ghost excerpt that the citing card owns
Given a map with a card "pricing-model"
And a conversation "pricing" whose chat log has these lines in order: line 0 spoken by the person "Hello", line 1 spoken by the agent "We pick a grid.", line 2 a tool result "pick a grid"
And every spoken line has a speaker, a time and a session
When the agent quotes the words "pick a grid" on "pricing-model" from "pricing"
Then the agent sees the excerpt id "pricing-model:ex1", the message position 1 and the span 3 to 14
And the card "pricing-model" in the map shows the ghost excerpt "pricing-model:ex1" with the words "pick a grid"
And the excerpt adds no open card and no unchallenged count
When the agent quotes the words "We pick" on "pricing-model" from "pricing"
Then the agent sees the excerpt id "pricing-model:ex2"
When the person accepts the card "pricing-model"
Then the excerpt "pricing-model:ex1" is a real node that the card cites

### 13.2

Ticket: v0/13

Scenario: Quotes that are not unique are refused with the case and write nothing
Given a conversation "design" whose chat log has line 3 spoken "We pick a grid.", line 7 spoken "the grid wins, and the grid is faster.", and line 9 spoken "aaa"
And a map with a card "layout"
When the agent quotes the words "grid" on "layout" from "design"
Then the agent sees a refusal that says "2 messages"
When the agent quotes the words "the grid" on "layout" from "design"
Then the agent sees a refusal that says 2 matches in one message
When the agent quotes the words "aa" on "layout" from "design"
Then the agent sees a refusal that says 2 matches
And the card "layout" shows no excerpt
And the map has no new excerpt

### 13.3

Ticket: v0/13

Scenario: Words that nobody said, or a message without a speaker, are refused
Given a conversation "pricing" whose chat log has a spoken line "seats are the unit we bill", a tool call line "run billing report", and a tool result line "invoice total 450"
And a last spoken line "unattributed remark" that has no speaker, no time and no session
And a map with a card "billing"
When the agent quotes the words "invoice total" on "billing" from "pricing"
Then the agent sees a refusal that says there is no exact match
When the agent quotes the words "billing report" on "billing" from "pricing"
Then the agent sees a refusal that says there is no exact match
When the agent quotes the words "unattributed remark" on "billing" from "pricing"
Then the agent sees a refusal
And the card "billing" shows no excerpt
And a later quote of the words "seats are the unit" on "billing" from "pricing" gives the excerpt id "billing:ex1"

### 13.4

Ticket: v0/13

Scenario: A bad conversation name or a bad argument form is refused before any read
Given a map with a card "billing"
And a conversation "pricing" whose chat log holds the spoken words "seats are the unit we bill"
When the agent quotes the words "seats" on "billing" from "../pricing"
Then the agent sees a refusal about the conversation name
When the agent quotes the words "seats" on "billing" from "a/b"
Then the agent sees a refusal about the conversation name
When the agent quotes the words "seats" on "billing" from "a..b"
Then the agent sees a refusal about the conversation name
When the agent quotes with the words given as the last argument and also with the text option
Then the agent sees a refusal and the map has no new excerpt
When the agent quotes "seats are the unit" on "billing" from "pricing" with the text option only
Then the agent sees the excerpt id "billing:ex1"

### 13.5

Ticket: v0/13

Scenario: Only a quote makes an excerpt, and nothing changes it afterward
Given a map with a card "billing"
And a conversation "pricing" whose chat log holds the spoken words "seats are the unit we bill"
When the agent adds a new excerpt node under "billing" with a plain add
Then the agent sees a refusal and the map has no new excerpt
When the agent quotes the words "seats are the unit" on "billing" from "pricing"
And the agent retitles or edits the excerpt "billing:ex1"
Then the agent sees a refusal and the excerpt keeps its words
When the person accepts the card "billing"
And the agent edits the excerpt "billing:ex1" again
Then the agent sees a refusal and the excerpt keeps its words
But the agent adds a note on the excerpt "billing:ex1" and the note appears

Notes for the binder of group F (11.x, 12.x, 13.x): verbs and flags come from `werk` with no args and `src/cli/verbs/*.ts`; person-only verbs need `--actor you`. For 13.x the conversation chat log is a file in the per-project chat folder: read `src/chat/log-file.ts`, `src/chat/log.ts`, `src/chat/raw.ts`, `src/chat/resolve.ts`, `src/chat/quote.ts`, `src/cli/verbs/quote.ts`, `src/cli/verbs/convos.ts` and their tests for the exact line format (speaker, time, session; tool call and tool result lines) and where `WERK_USER_DIR` matters; the test writes the chat log by hand into the copy's location, as the step's Given says. In 13.1 the step gives positions: "message position 1 and the span 3 to 14" etc.: check the output carries those numbers.
