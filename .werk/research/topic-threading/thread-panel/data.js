const DATA = {
  "note": "Shared sample data for the four mockups. Shortened from the assistant chat log. Times are of one day.",
  "topics": [
    { "id": "t1", "slug": "assistant-role", "colour": "topic-c1", "last": "03:49", "running": [], "unread": 0 },
    { "id": "t2", "slug": "tab-closing", "colour": "topic-c2", "last": "03:56", "running": [], "unread": 0 },
    { "id": "t3", "slug": "overnight-watch", "colour": "topic-c3", "last": "18:17", "running": [], "unread": 0 },
    { "id": "t4", "slug": "pipeline-fixes", "colour": "topic-c4", "last": "19:16", "running": ["[t4] try merge by a small agent"], "unread": 1 },
    { "id": "t5", "slug": "assistant-ux", "colour": "topic-c5", "last": "19:21", "running": ["[t5] topic threading options", "[t5] stop subagent output leaking"], "unread": 0 }
  ],
  "messagesInTimeOrder": [
    { "at": "03:42", "from": "you", "topic": "t1", "text": "what's your role here?" },
    { "at": "03:42", "from": "agent", "topic": "t1", "text": "I am the assistant in werk's pinned tab: I route your work and do none of it myself." },
    { "at": "03:48", "from": "you", "topic": "t2", "text": "I cannot close other tabs, can you fix this? Only your tab shouldn't be possible to close" },
    { "at": "03:49", "from": "agent", "topic": "t2", "text": "I started a subagent that finds the cause and fixes it. I also sent request r1 to the map manager." },
    { "at": "03:51", "from": "you", "topic": "t3", "text": "can you monitor the pipeline run if I start it and intervene if something is stuck or looping?" },
    { "at": "03:51", "from": "agent", "topic": "t3", "text": "Yes, I can start a watcher subagent for the run; it stops if this session ends or the Mac sleeps." },
    { "at": "03:56", "from": "late", "topic": "t2", "text": "fix closing chat tabs" },
    { "at": "03:56", "from": "agent", "topic": "t2", "text": "Fixed: every tab except the assistant tab now closes. The tab tests pass (6/6)." },
    { "at": "03:59", "from": "you", "topic": "t3", "text": "okay, so I'm clicking \"run\" on #v0" },
    { "at": "03:59", "from": "tool", "topic": "t3", "text": "Agent [t3] watch the overnight v0 run" },
    { "at": "03:59", "from": "agent", "topic": "t3", "text": "I started the watcher for your #v0 run. It checks at least every 10 minutes." },
    { "at": "12:03", "from": "you", "topic": "t3", "text": "how is it going?" },
    { "at": "12:03", "from": "agent", "topic": "t3", "text": "27 of 82 tickets are done, none are parked, and the watcher has made no intervention." },
    { "at": "18:11", "from": "you", "topic": "t3", "text": "I've stopped the build since the tests take way too long. Let's wrap up and analyse findings." },
    { "at": "18:12", "from": "late", "topic": "t3", "text": "watch the overnight v0 run" },
    { "at": "18:12", "from": "agent", "topic": "t3", "text": "The run is stopped: 40 tickets done, 47 not done, 14 h 10 min, $423." },
    { "at": "18:17", "from": "late", "topic": "t3", "text": "analyse run and suggest pipeline fixes" },
    { "at": "18:17", "from": "agent", "topic": "t3", "text": "The analysis is ready in .werk/research/v0-run-analysis.md." },
    { "at": "19:05", "from": "you", "topic": "t4", "text": "my few cents about each problem from the analysis doc: 1. hard test time limit, plus an overseer..." },
    { "at": "19:06", "from": "agent", "topic": "t4", "text": "I sent seven requests (r2-r8) to the map manager: test time limit, merge conflicts by an agent, ..." },
    { "at": "19:09", "from": "late", "topic": "t4", "text": "design a self-healing run overseer" },
    { "at": "19:09", "from": "agent", "topic": "t4", "text": "The overseer design is in .werk/research/run-overseer.md. I recommend a run monitor in plain code." },
    { "at": "19:21", "from": "you", "topic": "t5", "text": "Few issues with the assistant design: 1. subagent output is leaking into the main chat..." },
    { "at": "19:21", "from": "agent", "topic": "t5", "text": "On point 3: the prompt in your screenshot came from a subagent, not from me." }
  ],
  "arrivesWhileAThreadIsOpen": [
    { "at": "19:24", "from": "late", "topic": "t4", "text": "simulate chain limits and soft depends" },
    { "at": "19:24", "from": "agent", "topic": "t4", "text": "A higher chain limit does not solve it. Of 36 dropped links, 7 fits 6, 8 fits 22." }
  ],
  "filesAndRequestsOfT3": {
    "files": [".werk/research/overnight-watch.md", ".werk/research/orphan-processes.md", ".werk/research/v0-test-time.md", ".werk/research/v0-run-analysis.md"],
    "mapRequests": [],
    "subagents": ["watch the overnight v0 run (done)", "record and stop orphan processes (done)", "count v0 tests and find why slow (done)", "analyse run and suggest pipeline fixes (done)"]
  }
}
