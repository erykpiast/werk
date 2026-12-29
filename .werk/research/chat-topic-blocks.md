# Topic blocks in the assistant chat, and hidden internal numbers

## What changed

1. The main view shows one topic pill above each block of messages of one topic. A light tint of
   the pill's colour is behind the block.
2. The topic view shows the pill in the header and next to the composer only. No message has a pill.
3. A message that you send from a topic view stays in that topic. The composer has no `✕` button
   now. To send with no topic, leave the view first (`Esc` or "Show all").
4. The assistant prompt tells the assistant to show no request number, agent id, task id or log
   position.

## The rules for a topic

A line keeps the topic that werk stored with it. This applies to a reply block, a background call,
a late result, and a message that you sent from a topic view.

| Case | Rule |
|---|---|
| Your message from the main view | It takes the topic of the first reply block of its turn. |
| No reply block yet, but a background call | It takes the topic of the call until a block arrives. |
| No reply yet | No topic, no pill, no tint. |
| Reply with no `[tN]` prefix | Your message gets no topic. |
| Reply with several topic blocks | Your message takes the first. Each block keeps its own. |
| Late result with a topic | It joins the block of that topic, or starts one. |
| Late result with no topic | No tint. It splits the blocks around it. |
| Tool call, session line, time and cost line | It takes the topic of the line above, or else below. |
| Lone line between two parts of one topic | It joins them. |

The pure function is `web/topic-blocks.js`. The test is `src/topic-blocks.test.ts`.
The topic view still shows a main-view message under each topic of its reply.

## A message sent from a topic view

1. `Agent.send` stores the topic on the message in the chat log.
2. A reload reads the chat log. A compaction changes only the memory of the agent, not the log.
3. One fault was found and fixed. werk can file a message with a separate empty line. Then a reply
   under another topic also put the message into that other topic.
4. A ✓ or ✕ in the map, and a refused accept, also send the topic now.

## Internal numbers

| Source | Change |
|---|---|
| `prompts/assistant.md` | A rule. The answering block comes first. |
| `prompts/map-manager.md` | The last lines of a turn have no request number. |
| `werk request` output | It prints no number. |
| First message of a map manager request | It has no number. |

Old chat lines keep their numbers. werk does not rewrite a chat log.

## When the change takes effect

- The pane and `werk request` use the new code now.
- The new prompts and the new request header need a server restart. The server keeps its agent
  objects and its map manager feed across a hot reload.

## Checks

- `make typecheck` and `make lint` pass.
- The affected unit tests pass. The new pure file has 100% line coverage.
- The browser tests for the assistant and the chat history pass.
- In a combined run with other chat specs, `chat-scroll` and `chat-pane-refused` in
  `e2e/chat.e2e.ts` fail. They also fail on the code without this change. `chat.e2e.ts` alone passes.
- Under high machine load, other browser tests failed one time each and passed on a repeat.
- The full unit suite and the full browser suite did not run.

## Found, not changed

- "Clear context" on the assistant tab leaves the old messages on the screen until a page reload.
- Claude Code can start a reply by itself while you send a message. werk then counts that reply
  as the answer to your message, and the main view can give your message that topic.

## Cards

No card was changed. `#chat-assistant-topics` says nothing about blocks, or about a message from a
topic view. That is a candidate for one map request.
