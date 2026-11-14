### 16.1

Ticket: v0/16

Scenario: A card page shows its own body and its neighbours' titles
Given a project map with card "Storage" that has a body, a parent "Platform", and a dependency "Queue"
And "Queue" has a body with the unique text "queue-body-marker"
When I open the page of the card "Storage"
Then I see the body of "Storage"
And I see the titles "Platform" and "Queue" in its neighbour lists
And I see its marks with their reasons
But I do not see the text "queue-body-marker" anywhere on the page

### 16.2

Ticket: v0/16

Scenario: An unknown card address shows the not-found page
Given a project map that does not hold a card with the id "no-such-card"
When I open the page at the address of the card "no-such-card"
Then I see the not-found page of the server
And I do not see a card page with a title or a body

### 16.3

Ticket: v0/16

Scenario: A card added from the command line appears in every open page of that project only
Given the server runs with project "alpha" and project "beta"
And I have two browser tabs open on the map of "alpha"
And I have one browser tab open on the map of "beta"
When I run `werk add` in project "alpha" to add a card titled "Fresh card"
Then both "alpha" tabs show "Fresh card" without a reload
And the search of the header in an "alpha" tab finds "Fresh card"
And the count of cards in the header of an "alpha" tab goes up by one
But the "beta" tab does not change and does not read the map again

### 16.4

Ticket: v0/16

Scenario: A write made while the server was down shows after the server restarts
Given a browser tab shows the map of project "alpha" with card "First"
When the server stops
And I run `werk add` in project "alpha" to add a card titled "Added offline"
And the server starts again
Then the open tab reconnects and shows "Added offline" without a reload
And when I then write nothing, the tab does not change

### 16.5

Ticket: v0/16

Scenario: A ghost card is absent from the header
Given a project map with a real card "Visible card" and a ghost card "Ghost card"
When I open the map and type "card" in the search of the header
Then I see "Visible card" in the results
And I do not see "Ghost card" in the results
And the count of cards in the header does not include "Ghost card"

### 18.1

Ticket: v0/18

Scenario: A link with a script scheme renders as written text
Given a card whose body contains the text `[click me](javascript:alert(1))` and the text `[docs](https://example.com/docs)`
When I open the card in the map
Then I see `[click me](javascript:alert(1))` as written text, brackets included, and it is not clickable
And I see "docs" as a clickable link to the web address
And no script runs when I click the written text

### 18.2

Ticket: v0/18

Scenario: Code fences render in a box with colour chosen by tag
Given a card whose body has a fenced code block tagged `TS`, one tagged `nonsense-lang`, and one with no tag
And the code in each block has uneven indentation chosen by the writer
When I open the card in the map
Then the first block shows in a box with TypeScript syntax colour and a small corner label showing `TS`
And the second block shows its full code as plain text in the same kind of box, with the label `nonsense-lang`
And the third block shows its full code as plain text in the same kind of box, with no corner label
And a long line in each box scrolls sideways
And the indentation I wrote is unchanged in every box

### 18.3

Ticket: v0/18

Scenario: A card reference links and leaves trailing punctuation as text
Given the map has a card with the id `map-ghost` and a card with the id `what`
And a card body says "see map-ghost." and "the word what is plain English" and "see #what"
When I open the card in the map
Then I see `#map-ghost` in monospace as a link, and the full stop after it is plain text
And I see the bare word "what" in the second sentence as plain text, not a link
And I see `#what` in monospace as a link
When I click the `#map-ghost` link
Then the map opens the card `map-ghost`

### 18.4

Ticket: v0/18

Scenario: References inside headings, fences and URLs never link
Given the map has the card ids `map-log` and `ui-render`
And a card body has a heading "## About #map-log", a fenced code block that contains `map-log`, a code span containing only `ui-render`, a code span containing the command `run ui-render now`, and the address `https://example.com/page#map-log`
When I open the card in the map
Then the heading text shows `#map-log` as plain text, not a link
And the text inside the fenced block is plain code, not a link
And the code span with only `ui-render` shows as a monospace link `#ui-render`
And the code span with the command stays code and has no link
And the address with the `#map-log` fragment shows no link on the fragment

### 18.5

Ticket: v0/18

Scenario: A removed card and a discarded ghost stop linking, and a restore brings the link back
Given the map has a card `legacy-importer` and a proposed ghost card `new-idea`
And another card's body mentions `#legacy-importer` and `#new-idea`
And both mentions show as monospace links
When I remove the card `legacy-importer` and discard the ghost `new-idea`
Then the mention of `legacy-importer` shows as plain text with no link
And the mention of `new-idea` shows as plain text with no link
When I restore the card `legacy-importer`
Then the mention of `legacy-importer` shows as a monospace `#legacy-importer` link again
And the mention of `new-idea` is still plain text

Notes for the binder of group H (16.x, 18.x, browser): these are browser steps; write Playwright tests (`hd-16.1.e2e.ts` ... run with `bunx playwright test .werk-heldout/hd-16.1.e2e.ts`; the config at `playwright.config.ts` matches `**/*.e2e.ts`; check that a browser is installed: `bunx playwright --version`, and if chromium is missing try `bunx playwright install chromium` once, which is allowed, and say so). Use `.werk-heldout/hd-lib18.ts` `site()` (copy of the base project plus a running `werk serve --port 0`); read it, and read `src/server/*` (`page.ts`, `project-routes.ts`, `live.ts`, `channel.ts`) and `client/**` to learn what the browser actually gets. IMPORTANT: look hard at what the served page is today (it may be only a placeholder: `<body>werk</body>`; there may be no client bundle, no card page, no header, no map view). The steps say "open the page of the card", "the header", "search of the header", "count of cards in the header", "the not-found page of the server", "tabs show X without a reload". Determine which of these screens/routes exist. When the screen the step reaches the product through does not exist and it is the job of v0/17 (home view), v0/19 (card page), or v0/20 (header, breadcrumbs, counts, search), answer "unbuilt" with that owner; when the capability belongs to the step's own ticket (v0/16: the read API / live channel / not-found behaviour of the server; v0/18: rendering of bodies) answer "fail". Still write the test the way a user would drive it (open the card address in the browser, look for the text) so the test passes once the screens exist; the test must fail now with a clear message. For routes that exist (e.g. `/p/<name>/api/card/<id>`, `/p/<name>/live`, `/projects`) you may add a second, protocol-level check inside the same test for the parts of a step that the existing server already serves, but the step's browser-visible Then lines decide the result. 16.3 and 16.4 involve two projects / a server restart: with `werk serve` a second start in another folder adds that folder to the running server; stopping and starting the server again must keep the same project list (`WERK_USER_DIR`) and the tab must reconnect.
