# Evidence for the card: see all messages of one topic

**Recommendation: option A, filter the chat.** A click on a topic pill shows only that topic.

## Open the prototypes

- [A. Filter the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-a-entry.html)
- [B. Panel beside the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-b-entry.html)
- [C. Topic list in the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-c-entry.html)
- [D. Topics view in the main area](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-d-entry.html)

## How a card shows evidence

1. The "Evidence" section lists the nodes that the card links with `supported_by`.
2. Each row is a button. It shows the title and `finding` as plain text. A row cannot hold a clickable link.
3. A click on a row opens the source card. That card shows `url` as a link that opens a new tab.
4. The source `body` shows Markdown images and links.

So the user needs two clicks from the Evidence section. The card body below also holds the four links, for one click.

## The mockup files

The server has no route for `.werk/research/` or `.werk/prototypes/`. The route `/api/image` serves any file in `.werk/attachments/` with its content type, also HTML.

Each mockup page is now one self-contained HTML file in `.werk/attachments/`. The CSS and the scripts are inside the file. The links between the two pages of a mockup work.

`werk prototype` is not necessary. It starts new build agents.

## The options

All files are in `/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/.werk/attachments/`. All options also need the same shared work (estimate: 100 to 150 lines).

### A. A click on a topic pill filters the chat to that topic

- **User does:** clicks a pill. Presses Esc or "Show all" to leave.
- **Main cost:** the user cannot see one topic and the full chat together. Small: 100 to 150 lines.
- **Screenshots:** `topic-threading-a-entry.png`, `topic-threading-a-thread.png`
- **Link:** http://localhost:4000/p/iqaluit/api/image?name=topic-threading-a-entry.html

### B. A panel beside the chat shows one topic

- **User does:** clicks a pill or "9 in thread". Presses Esc or the close button to leave.
- **Main cost:** the panel covers about half of the map and needs a second input box. Large: 250 to 350 lines.
- **Screenshots:** `topic-threading-b-entry.png`, `topic-threading-b-thread.png`
- **Link:** http://localhost:4000/p/iqaluit/api/image?name=topic-threading-b-entry.html

### C. The chat column can switch to a list of topics

- **User does:** switches from "Time" to "Topics", and opens a topic. Switches back to leave.
- **Main cost:** the column is narrow, and the list moves when results arrive. Medium: 200 to 300 lines.
- **Screenshots:** `topic-threading-c-entry.png`, `topic-threading-c-thread.png`
- **Link:** http://localhost:4000/p/iqaluit/api/image?name=topic-threading-c-entry.html

### D. A Topics view in the main area shows each topic

- **User does:** clicks the "Topics" view or a pill. Clicks "Map" to leave.
- **Main cost:** the user leaves the map, and the file list needs new data. Largest: 350 to 450 lines.
- **Screenshots:** `topic-threading-d-entry.png`, `topic-threading-d-thread.png`
- **Link:** http://localhost:4000/p/iqaluit/api/image?name=topic-threading-d-entry.html

## Why A

1. The chat stays as it is, and A adds only the extra feature.
2. A is the smallest option, so the user can test the topic labels soon.
3. The shared work stays useful for B, C or D.

Choose D if topics and subagent logs must be in one place. Request r11 asks for a subagent log view, so design the two together.

## Commands for the map manager

Run them in the order below. The card ids are proposals. `chat-assistant-topics` is the best parent that I found. Because it is the parent, a `depends_on` link to it is refused.

```bash
werk add chat-topic-view --kind card --status open --who you --parent chat-assistant-topics \
  --title 'The person can read all messages of one topic together' \
  --why 'Messages of several subjects mix in time order. A view of one topic shows its state without a search through the whole chat.' \
  --body 'The recommended form is a filter in the chat. Review the choice when one topic and the full chat must show side by side, or when topic files and subagent runs need the same place.

Try the mockups (sample data; the yellow notes are not part of the design):

- [A. Filter the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-a-entry.html)
- [B. Panel beside the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-b-entry.html)
- [C. Topic list in the chat](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-c-entry.html)
- [D. Topics view in the main area](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-d-entry.html)'

# A
werk add chat-topic-view:opt0 --kind option \
  --title 'A click on a topic pill filters the chat to that topic' \
  --body 'A click on a pill shows only that topic, and Esc shows all again. It adds no new place. One topic and the full chat cannot show together. Smallest to build.

[Open the prototype](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-a-entry.html)

![Full chat](/p/iqaluit/api/image?name=topic-threading-a-entry.png)

![One topic](/p/iqaluit/api/image?name=topic-threading-a-thread.png)'
werk link chat-topic-view:opt0 chat-topic-view --type alternative_to
werk add chat-topic-view:opt0:src0 --kind source \
  --title 'Mockup: the chat filtered to one topic' \
  --url '/p/iqaluit/api/image?name=topic-threading-a-entry.html' \
  --finding 'A clickable mockup on sample data. Open this row for the screenshots and the link.' \
  --body '![Full chat](/p/iqaluit/api/image?name=topic-threading-a-entry.png)

![One topic](/p/iqaluit/api/image?name=topic-threading-a-thread.png)'
werk link chat-topic-view:opt0 chat-topic-view:opt0:src0 --type supported_by
werk link chat-topic-view chat-topic-view:opt0:src0 --type supported_by

# B
werk add chat-topic-view:opt1 --kind option \
  --title 'A panel beside the chat shows one topic' \
  --body 'A click on a pill or a thread count opens a panel with that topic. The full chat stays in view. The panel covers about half of the map and needs a second input box. Large to build.

[Open the prototype](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-b-entry.html)

![Full chat](/p/iqaluit/api/image?name=topic-threading-b-entry.png)

![Panel open](/p/iqaluit/api/image?name=topic-threading-b-thread.png)'
werk link chat-topic-view:opt1 chat-topic-view --type alternative_to
werk add chat-topic-view:opt1:src0 --kind source \
  --title 'Mockup: a topic panel beside the chat' \
  --url '/p/iqaluit/api/image?name=topic-threading-b-entry.html' \
  --finding 'A clickable mockup on sample data. Open this row for the screenshots and the link.' \
  --body '![Full chat](/p/iqaluit/api/image?name=topic-threading-b-entry.png)

![Panel open](/p/iqaluit/api/image?name=topic-threading-b-thread.png)'
werk link chat-topic-view:opt1 chat-topic-view:opt1:src0 --type supported_by
werk link chat-topic-view chat-topic-view:opt1:src0 --type supported_by

# C
werk add chat-topic-view:opt2 --kind option \
  --title 'The chat column can switch to a list of topics' \
  --body 'A switch above the chat groups the messages by topic. All topics and their state show in one list. The column is narrow, and the list moves when results arrive. Medium to build.

[Open the prototype](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-c-entry.html)

![Time order](/p/iqaluit/api/image?name=topic-threading-c-entry.png)

![Topic list](/p/iqaluit/api/image?name=topic-threading-c-thread.png)'
werk link chat-topic-view:opt2 chat-topic-view --type alternative_to
werk add chat-topic-view:opt2:src0 --kind source \
  --title 'Mockup: a topic list in the chat column' \
  --url '/p/iqaluit/api/image?name=topic-threading-c-entry.html' \
  --finding 'A clickable mockup on sample data. Open this row for the screenshots and the link.' \
  --body '![Time order](/p/iqaluit/api/image?name=topic-threading-c-entry.png)

![Topic list](/p/iqaluit/api/image?name=topic-threading-c-thread.png)'
werk link chat-topic-view:opt2 chat-topic-view:opt2:src0 --type supported_by
werk link chat-topic-view chat-topic-view:opt2:src0 --type supported_by

# D
werk add chat-topic-view:opt3 --kind option \
  --title 'A Topics view in the main area shows each topic' \
  --body 'A view beside the map shows the thread of a topic with its files, subagent runs and map requests. The person leaves the map to read it. The file list needs new data. Largest to build.

[Open the prototype](http://localhost:4000/p/iqaluit/api/image?name=topic-threading-d-entry.html)

![Map view](/p/iqaluit/api/image?name=topic-threading-d-entry.png)

![Topics view](/p/iqaluit/api/image?name=topic-threading-d-thread.png)'
werk link chat-topic-view:opt3 chat-topic-view --type alternative_to
werk add chat-topic-view:opt3:src0 --kind source \
  --title 'Mockup: a Topics view in the main area' \
  --url '/p/iqaluit/api/image?name=topic-threading-d-entry.html' \
  --finding 'A clickable mockup on sample data. Open this row for the screenshots and the link.' \
  --body '![Map view](/p/iqaluit/api/image?name=topic-threading-d-entry.png)

![Topics view](/p/iqaluit/api/image?name=topic-threading-d-thread.png)'
werk link chat-topic-view:opt3 chat-topic-view:opt3:src0 --type supported_by
werk link chat-topic-view chat-topic-view:opt3:src0 --type supported_by
```

## Verified

I used only `GET` requests against the running server on port 4000.

1. All 8 HTML pages and all 8 screenshots return status 200 with the correct content type. Each response is equal to the file.
2. A headless browser opened all 8 pages with no script error and no missing file. It clicked the main controls of each mockup, and they work.
3. In the running app, I put the planned card, option and source texts into a temporary page element. All 16 images loaded, and all 12 links opened a mockup in a new tab.

Not verified:

- I did not run the `werk` commands. A check of the shell syntax passes.
- The real card does not exist, so I did not see its "Evidence" section. The section description comes from `web/app.js`.

## Limits

- The links work while `werk serve` runs on port 4000 and the project name is `iqaluit`. The `url` field of a source has no port, so it survives a port change.
- Git ignores `.werk/attachments/`. The screenshots and the mockups exist only in this checkout.
- A link without the full `http://` address opens in the same tab. Card bodies use the full address for this reason.
- The server reads the files as they are now. A later edit in `.werk/research/topic-threading/` does not change them.
