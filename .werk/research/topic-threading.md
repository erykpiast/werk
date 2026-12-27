# See all messages of one topic in the assistant chat

**Recommendation: option A, filter the chat.** Click a topic pill, and the chat shows only that topic.

Look at the mockups: `topic-threading/<option>/entry.png` and `thread.png`. The notes in yellow are not part of the design. The message counts differ between mockups and have no meaning.

## The options

| | A. Filter the chat | B. Panel beside the chat | C. Topic list in the chat | D. Topics view in the main area |
| --- | --- | --- | --- | --- |
| Folder | `filter-in-place` | `thread-panel` | `topic-list-in-pane` | `topics-view` |
| Enter | Click a pill | Click a pill or "9 in thread" | Switch from "Time" to "Topics" | Click the "Topics" view or a pill |
| Leave | Esc or "Show all" | Esc or the close button | Switch back to "Time" | Click "Map" or another view |
| Late result of the open topic | Shows in the filtered chat | Shows in the panel and the chat | Shows in the open section | Shows in the thread |
| Late result of another topic | A "+2 in t4" badge in the top bar | Shows in the chat only, with a "new" mark | Its section moves to the top with a dot | Its row moves to the top with a count |
| Topic of a new message | The open topic. Remove the pill to let the assistant choose | Panel box: that topic. Chat box: the assistant chooses | "Reply here" sets it. If not, the assistant chooses | The selected topic. Remove the pill to let the assistant choose |
| Cost after the shared work (estimate) | Small: 100 to 150 lines | Large: 250 to 350 lines | Medium: 200 to 300 lines | Largest: 350 to 450 lines |

## What each option is good and bad at

- **A.** It adds no new place, and it uses the input box that exists. You cannot see one topic and the full chat at the same time.
- **B.** You see one topic and the full chat together. It covers about half of the map. It needs a second input box with its own draft and screenshots.
- **C.** You see all topics and their state in one list. The column is narrow, and the list moves when results arrive.
- **D.** It has space for the files, subagent runs and map requests of a topic. You leave the map to read it. No record lists the files of a topic today, so that part needs new data.

## Shared work: each option needs it

1. **Read a topic from the full chat log.** The server sends the chat pane only the last 200 log lines. The assistant log had 1,792 lines. Its last 200 lines held none of your 18 messages and no message with a topic.
2. **Give your messages a topic.** They have none today. Take the topic from the reply in the same turn. In the log, each of the 18 turns has one topic.
3. **Send a message into a topic.** The input box sends the topic id. The server records it and tells the assistant.
4. **Keep the topic of old subagent calls.** When the server does not have a call in memory, it searches only the last 200 lines. A late result can then lose its topic.
5. **Keep topic numbers unique after "Clear context".** The clear moves the log to another conversation. The new assistant can start at `t1` again, and old topics leave the thread.

Estimate for the shared work: 100 to 150 lines, plus tests.

## Limits of all four options

- One reply block has one topic. Your message with five points got one topic, `t5`.
- The assistant chooses the topic. No option lets you move a message to another topic.
- A thread shows only lines with a topic. It hides tool output, also the subagent output that shows in the chat by error. That error needs its own fix.

## Why A

1. You asked for an extra feature, and the chat stays as it is.
2. It is the smallest option, so you can test the topic labels in real use soon.
3. The shared work stays useful if you change to B, C or D later.

Choose D if you want one place for topics and subagent logs. Your request for a subagent log view needs space in the same area, so design both together.

## Not built as a mockup

**Each topic is its own agent conversation.** A topic is then a tab, and no message gets a wrong label. But you choose the topic before you type, and you lose the single assistant.
