# Where the user reads research documents inside werk

**Recommendation: option A, a reader panel beside the chat.** The document and the chat stay
visible together. The list of all documents is a second mode of the same panel.

## Open the mockups

| Option | Open | Opens with a document and a selection |
| --- | --- | --- |
| A. Reader panel beside the chat | [A](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-a.html) | [A, reading](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-a.html#read) |
| B. Docs view in the main area | [B](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-b.html) | [B, reading](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-b.html#read) |
| C. Overlay with quick open (Cmd+P) | [C](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-c.html) | [C, reading](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-c.html#read) |
| D. Document tabs in the chat column | [D](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-d.html) | [D, reading](http://localhost:4000/p/iqaluit/api/image?name=doc-viewer-d.html#read) |

All four show the 20 real documents of `.werk/research/` and their real writers. The card and
the chat lines are sample data. The yellow notes are not part of the design. In each mockup,
a text selection adds a quote to the composer, and Enter shows the text that the agent gets.

## What exists today

### Documents that agents write

| Place | Count today | In git | What it is |
| --- | --- | --- | --- |
| `.werk/research/` | 20 `.md`, plus mockup folders | no, and not ignored | research from subagents |
| `.werk/attachments/` | 16 `.html` (4 are these mockups), many `.png` | ignored | mockups, pasted images |
| `.werk/prototypes/` | 51 `.html` | 215 files tracked | built options, card evidence |
| `.werk/specs/` | 1 `.md` | tracked | build spec |
| `.werk/tickets/`, `plans/`, `runs/`, `archive/` | about 6,000 `.md` | about 2,400 tracked | pipeline prompts and reports |

Put `research`, `specs` and the HTML mockups in the list. Leave the pipeline folders to the
Board and Measure views.

### What gets lost

- `.werk/research/` is not in git. It exists only in this worktree. `git clean` or a removed
  workspace deletes it.
- A prototype artifact stays in the OS temporary folder unless its option has a card.
- A headless build session gets its own temporary folder. werk deletes it at the end.
- A subagent report that no file holds is only in the Claude Code transcript. Claude Code
  deletes transcripts after 30 days by default (from `subagent-logs.md`).

### Who wrote a document

- Today, the Claude Code transcripts name the writer for 19 of 20 documents. All 19 writer
  runs have a topic id in the description. `gap-fix-plan.md` has no writer.
- werk does not keep this. `subagents.jsonl` holds the run name and topic, but it cuts each
  tool line at 80 characters. The file path is lost.
- A hook on `Write` and `Edit` is not sufficient. Four of the 19 documents are written by a
  shell command.
- Fix: werk records `path, conversation, run, topic, time` at each `Write` or `Edit` of a
  document, and for each document path in the final report of a run.

### Rendering, serving, links

- `web/md.js` renders card and chat text: headings, flat lists, tables, code, links, card
  ids. It flattens nested lists. It has no source line numbers.
- The server has no route for `.werk/research/`. `/api/image` serves any plain file name in
  `.werk/attachments/`.
- A chat reply names a document as a code span: 14 of 14 mentions in the assistant log. It
  is not a link. A relative Markdown link to the file renders, but it opens a page that is
  not found.
- A card shows evidence as `supported_by` rows. A source card shows its `url` as a link.
- The composer already sends references: the open card, and `[Image #1] = <path>` for a
  pasted image.

## Shared by all four options

### Links

1. **Chat.** A code span that holds the path of a known document becomes a link. The agent
   prompts do not change. `md.js` already does this for card ids.
2. **Card to document.** A source node whose `url` is a document path opens the reader. A
   document path in card text becomes a link. No new event type is necessary.
3. **Document to card.** The reader header lists the cards that link the document, and the
   card ids that its text mentions. Do not add automatic rows to card pages:
   `decision-audit-ui-project.md` mentions 120 ids.

### Selection to chat

The user selects text and clicks "Ask about this". The composer shows a quote chip: file,
lines, section, and the text. `×` removes it. A click opens the document at those lines.
The composer can hold more than one chip. The chips stay in the draft of the tab.

The message carries them as images are carried now:

```
[Selection #1] .werk/research/subagent-logs.md, lines 137-137, section "The status line (item 5)"
> Each pill can show these values. All come from verified events.
```

- The quote goes with the lines, because an agent can edit the document after the selection.
- A long selection is cut at 2,000 characters. The agent reads the rest from the file.
- The assistant prompt needs one new rule: pass the selection to the subagent.
- If the document has a topic, the composer can set that topic for the message.
- HTML mockups get a preview, but no selection in the first version.

### What keeps the server from serving other files

1. The server scans a fixed list of folders. It answers only for a path that the scan found.
2. It resolves symbolic links and requires the result to be inside the folder.
3. It serves only `.md`, `.png`, `.jpg`, `.svg` and `.html`. It refuses dot files and `..`.
4. It never serves the root of `.werk/`. `serve.lock` holds the server token.
5. HTML and SVG get `Content-Security-Policy: sandbox allow-scripts`, and the reader shows
   them in a sandboxed frame.
6. A Markdown document does not load remote images.

The existing checks stay: only this computer, only a loopback host name.

**A risk that exists today.** `/api/image` sends an HTML attachment with no sandbox header
(checked on the running server). The script of that file runs as the werk page. By the code,
it can read the server token and then call every write route. Agents write these files. Item
5 must also apply to `/api/image`. These four mockups are served this way.

## The four options

Line counts are estimates, without tests. The shared work is about 350 to 420 lines: two
routes with their guard (90), the writer record (70), path links (30), source line numbers
and relative links (40), the selection chip and send (130).

| | A: panel | B: view | C: overlay | D: tabs |
| --- | --- | --- | --- | --- |
| Where the preview goes | over the right of the map | the whole left pane | over the window | the chat log area |
| Document and chat together | yes | yes | no | document and composer only |
| Map while you read | narrow | hidden | hidden | full |
| Reading width at 1440 px | about 600 px | about 700 px | about 800 px | about 400 px |
| Room for the list | the panel | a permanent column | a palette | a menu |
| Own lines, after the shared work | 150 to 220 | 250 to 300 | 150 to 200 | 250 to 300 |

### A. Reader panel beside the chat

- **List:** a "Documents" button in the header opens the panel in list mode, with a text
  filter and topic groups.
- **Card link:** opens the panel over the card. The card stays visible.
- **Address:** a `doc` part on the current address, so Back and reload work.
- **Selection:** the chip appears in the composer at once.
- **Cost:** at 1440 px the map keeps about 435 px. On a narrow window the panel takes the
  whole left pane.

### B. Docs view in the main area

- **List:** a permanent column, with topic chips and a text filter.
- **Card link:** leaves the card and opens the Docs view. Map returns.
- **Address:** `/docs/<path>`.
- **Selection:** the chip appears in the composer at once.
- **Cost:** the largest change. The user cannot see the card and the document together.

### C. Overlay with quick open

- **List:** a palette on Cmd+P, with a search field and arrow keys.
- **Card link:** opens the overlay. Escape returns.
- **Address:** a `doc` part, as in A.
- **Selection:** quotes collect at the bottom of the overlay. "Ask in chat" closes it.
- **Cost:** the user cannot read the document and the reply together. That is against the
  reason of #ui-layout: the view and the chat stay in sight.

### D. Document tabs in the chat column

- **List:** a menu at the tab strip.
- **Card link:** opens or focuses a document tab.
- **Address:** none. Tabs are kept by the browser.
- **Selection:** the composer is below the document and names the chat that gets the message.
- **Cost:** the reply is not visible while you read. With three documents, the other chat
  tabs scroll out of view. It changes #chat-tabs-strip. The subagent log study rejected
  tabs for the same reason.

## One place for documents, subagent logs and Flow chats

Make one **reader panel** with three kinds of content: a document, a chat log, a subagent
log. Only one is open at a time. All have the same header, close button and Escape.

- The Flow chats panel is built. It has this shape and position, but only inside Flow. Move
  its frame out of Flow, so that every view can open it.
- `subagent-logs.md` plans a log panel on the map side and an `Agents` view with a run list.
  The same frame holds the log. A document header links to the log of its writer. A log
  links to the documents that the run wrote.
- With B, the Docs view and the log panel are two places. With C, the log covers the chat,
  which the log study rejected. With D, logs become more tabs.

## Why A

1. Reading and discussion happen together, which is the flow that the user described.
2. It uses a panel shape that werk already has, and that the log plan needs.
3. It adds no view and does not change the chat column or the tab strip.

Choose B if you want to browse and compare documents as a library, more than to discuss one.
The list of A can later move into the `Agents` view as a second list.

## Questions for the user

1. Do `.werk/research/` documents go into git? Today they can be lost with the workspace.
2. Is the default list correct: research, specs and HTML mockups, without pipeline reports?

## Not verified

- That a mockup script can read the token. The header is checked, the attack is not run.
- Selection in an HTML document. It needs a script inside the sandboxed frame.
- A list with hundreds of documents, and live updates while an agent writes.
- Several projects. Each project has its own list in all four options.

## Sources of the mockups

`.werk/research/doc-viewer/`: the design files and screenshots of each option, and the shared
kit. `werk prototype` built the four options (tier `output`). No file in `web/` or `src/`
changed, and no card changed.
