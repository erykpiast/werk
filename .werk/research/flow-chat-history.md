# A read-only chat history in the Flow view

Topic t5. Checked on the uncommitted working tree. Another agent adds topic filtering at the same time.

## Recommendation

Use A: a `Chats` table in Flow and a read-only panel for the transcript.

1. It uses the form that Flow already has: a table, filter pills and a search box.
2. It needs the least new code of the four.
3. Its panel can also show a subagent log, so one component serves both views.
4. The chat pane stays in view.

Change two things from the mockup:

- The list follows the Flow scope. A chat is in scope if its home card is in the subtree. The mockup does not do this.
- The panel must not cover the search box and the state pills. In the mockup it does.

Choose B if you read long histories more than you look at running chats.

## Open the mockups

- [A. Table and side panel](http://localhost:4000/p/iqaluit/api/image?name=flow-chat-a.html)
- [B. Chats sub-view with a reader](http://localhost:4000/p/iqaluit/api/image?name=flow-chat-b.html)
- [C. Live wall](http://localhost:4000/p/iqaluit/api/image?name=flow-chat-c.html)
- [D. Chats under their cards](http://localhost:4000/p/iqaluit/api/image?name=flow-chat-d.html)

The files are `.werk/attachments/flow-chat-<a-d>.html`, with `-entry.png` and `-detail.png` for each. Git ignores that folder. The links work while `werk serve` runs on port 4000.

The mockups use titles and text from real chats. These parts are invented: the state of each chat, the counts per state, the new live lines, and the text of the waiting chat.

## Compare

| | A: table and panel | B: sub-view | C: live wall | D: by card |
| --- | --- | --- | --- | --- |
| Find a running chat | first rows | first group | always in view | `live chat` pill |
| Find an open or parked chat | state pill, search | group, search | open a second list, search | find its card first |
| Find a finished chat | state pill, search | closed group, search | second list, search | find its card first |
| Live without a click | dot, time, one preview line | the selected chat and the list | all running chats | dot and count |
| Live after a click | the transcript | the transcript | the transcript | the transcript |
| Fit with Flow today | one more section | a second mode of the tab | a band above the counts | one more column |
| New code after the shared part (estimate) | 150 to 200 lines | 200 to 250 | 250 to 300 | 200 to 250 |
| Main weakness | Flow gets longer | two transcripts side by side look the same | the counts move down 400 to 640 px | it hides when a chat ran |

More on each weakness:

- **A.** The section puts the status loop about 420 px lower.
- **B.** A person can type in the chat pane and think that the text goes to the chat on the left.
- **C.** A chat that starts or ends moves the content below the band. The boxes are narrow, so titles and commands are cut.
- **D.** `#v0` shows `49d ago` for its last card move, but its chat is 1 hour old. Most cards have one or two chats, and many chats have no title.

## What data exists

| Item | Fact |
| --- | --- |
| Source | `.werk/conversations/<name>/chat.jsonl`, plus `session` and `settings.json` |
| Size | 332 folders, 34 MB, the oldest line from 2026-09-10 |
| Activity | 13 chats have a line in the last day, 18 in the last 7 days, 53 in the last 30 days |
| Long chats | 61 chats have more than 200 lines |
| Home card | 17 folders have none. The others point at 227 cards |
| List route | `/api/convos` gives name, kind, home card, title, status, background tasks |
| Not in that route | the time of the last line, the number of turns |
| Transcript route | `/api/chat/history` gives the last 200 lines only |

Pipeline agent sessions are not chats. They are not in this folder.

## Live updates

Live updates are possible for every ongoing chat.

- The server sends `chat`, `delta`, `status`, `background` and `asks` events of every live conversation to every page. Each event names its conversation. A 45 s read of `/api/live` showed this for the assistant, the only chat that wrote at that time. The rest comes from the code.
- An ongoing chat always has its agent in the server, so it always sends events.
- The page already draws every chat into a hidden log. The reader needs no new live channel.

Limits:

1. The channel replays nothing. The reader must read the log again on each connect. #chat-reconnect-redraw is open and postponed.
2. If you open a chat in the middle of a reply block, the block can show without its start. The finished block replaces it.
3. A subagent line shows in the transcript of a normal tab. The assistant chat filters these lines, and the reader must use the same filter.

## The states

`Open` and `parked` are not server facts. Each browser keeps them in its local storage. The server has no `finished` state. A rule is necessary. This one uses only data that exists:

| State | Rule |
| --- | --- |
| waiting | a question is open |
| running | a turn or a background task runs |
| dead | the agent stopped with an error |
| open | idle, and on the tab strip of this browser |
| parked | every other chat |

Do not add `finished`. A parked chat can always continue.

## Work that every design needs

Estimate: 200 to 250 lines, plus tests.

1. A route that reads one log in pages. It must not create an agent. `/api/chat/history` creates one.
2. The time of the last line and the turn count in the list.
3. A renderer for a read-only transcript. Use the renderer of the chat pane.
4. **No next-action buttons in the reader.** A click on one sends a message to the tab in use, which can be a different chat.
5. A transcript element outside the `#flow` content. Flow draws that content again on each map change, which loses the scroll position.

## Together with the subagent log view

`.werk/research/subagent-logs.md` recommends a separate `Agents` view: a run list and a read-only log panel.

The two readers are the same thing: a header, a read-only log and live lines. Build one panel.

| Chat design | With the `Agents` view |
| --- | --- |
| A | Best. Chats in Flow, runs in `Agents`, one panel for both |
| B | Add a third segment: `Map counts`, `Chats`, `Agents`. One place for all logs |
| C | Poor. Running agents add boxes, and the band grows |
| D | Poor. A run belongs to a chat first, and only some runs have a card |

With A:

1. An `Agent` call line in a chat transcript opens the log of that run in the same panel. A back button returns to the chat.
2. The header of a run log names its chat. A click opens that chat.

The subagent study kept runs out of Flow because #ui-flow gives Flow to map cards. Chats in Flow change that card too. If you want one place for chats and runs, choose B and add the `Agents` segment.

## Topic filtering

The reader can show the same topic chips as the chat pane. Use the topic filter of the other agent after it is merged. I did not check that code.

## The map

#ui-flow says that the Flow tab counts the map's cards. A chat history does not count cards. When you choose, the map needs a new child card under #ui-flow, or an amend of it. No card changed.

## Found during this work

`werk serve` listens on all network interfaces, and I found no check of the caller. Another machine on the same network can read all chats and send a message, unless a firewall stops it. I did not test this from another machine. A history view makes the old chats easier to read.

## Not verified

- Live updates of two chats that write at the same time.
- The speed of a paged read of the largest log.
- The mockups in a narrow window. All checks used 1440 by 900.
