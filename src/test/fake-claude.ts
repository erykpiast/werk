/**
 * A stand-in for the `claude` CLI, put first on PATH by setup.ts. It speaks just enough of
 * `--input-format stream-json` / `--output-format stream-json` for agent.ts to run a turn,
 * and records what it was asked so a test can read it back.
 *
 * Steered by environment variables, read at spawn time:
 *
 *   FAKE_CLAUDE_LOG      file: one JSON line per launch ({argv}) and per stdin line ({stdin})
 *   FAKE_CLAUDE_MODE     ok (default) | crash | flaky | late | gone | ask | hang
 *                          ok    init, then one assistant reply and a result per user turn
 *                          crash read one turn, write FAKE_CLAUDE_STDERR, exit 1, no init
 *                          flaky the first launch of a log acts as crash, every later one as
 *                                FAKE_CLAUDE_AFTER (default ok)
 *                          late  init, then read one turn, write FAKE_CLAUDE_STDERR, exit 1:
 *                                a crash after the agent named its session
 *                          gone  with --resume: "No conversation found with session ID", exit 1;
 *                                without it: ok
 *                          ask   per user turn, one can_use_tool request; the answer is logged,
 *                                then the turn ends with a result
 *                          hang  init, then never finish a turn
 *   FAKE_CLAUDE_SESSION  the session id init reports (default sess-<pid>)
 *   FAKE_CLAUDE_STDERR   what crash writes (default "boom")
 *   FAKE_CLAUDE_SUGGEST  JSON permission_suggestions for ask mode
 *
 * In ok mode, a marker in the message steers that one turn, so a browser test can reach each
 * state of the pane through the one fake that the server was started with:
 *
 *   [fake:ask]   one can_use_tool request, as in ask mode
 *   [fake:question]  one AskUserQuestion request with two options
 *   [fake:tool]  a Bash call "werk stale" that runs three seconds, then a reply
 *   [fake:dead]  an exit with a three-line error after init, as late mode
 *   [fake:subagent]  a subagent call whose input streams, the subagent's own reply, command
 *                and result, a command it runs in the background, and a result of the call
 *   [fake:topic] the assistant's shape of turn: a reply block under topic t1, a background
 *                subagent call under t1, then the subagent's late result (#chat-assistant-topics)
 *   [fake:topic2] the same turn under topic t2
 *   [fake:stream] a reply block under topic t1 that streams for a while before it ends
 *
 * Launched with `--print <prompt>` and no stream-json input — the way sample.ts and
 * prototype.ts call it — it logs the launch and exits 0 with no output.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const argv = process.argv.slice(2)
const env = process.env
const record = (entry: unknown) => {
  if (env.FAKE_CLAUDE_LOG) appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify(entry) + '\n')
}
const out = (event: unknown) => process.stdout.write(JSON.stringify(event) + '\n')

record({ argv, pid: process.pid })

if (!argv.includes('--input-format')) process.exit(0)

const resume = argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null
let mode = env.FAKE_CLAUDE_MODE ?? 'ok'
if (mode === 'gone' && !resume) mode = 'ok'
// The launch just recorded is the first when the log holds one launch.
if (mode === 'flaky') {
  const launched = env.FAKE_CLAUDE_LOG
    ? readFileSync(env.FAKE_CLAUDE_LOG, 'utf8')
        .split('\n')
        .filter((l) => l.includes('"argv"')).length
    : 1
  mode = launched > 1 ? (env.FAKE_CLAUDE_AFTER ?? 'ok') : 'crash'
}
const session = env.FAKE_CLAUDE_SESSION ?? `sess-${process.pid}`

if (mode !== 'crash' && mode !== 'gone') {
  out({ type: 'system', subtype: 'init', session_id: session })
}

let turn = 0
let waitingFor: string | null = null

const finish = () =>
  out({
    type: 'result',
    duration_api_ms: 1200,
    total_cost_usd: 0.001,
    // Summed over every call of the turn — ten times what one call used. agent.ts must
    // read context from the assistant event's usage instead (#werk-test-behaviours-agent 8).
    modelUsage: { fake: { inputTokens: 999999, outputTokens: 99999, contextWindow: 1000000 } },
  })

createInterface({ input: process.stdin }).on('line', (line) => {
  let msg: any
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  record({ stdin: msg })

  if (msg.type === 'control_response') {
    if (waitingFor && msg.response?.request_id === waitingFor) {
      waitingFor = null
      finish()
    }
    return
  }
  if (msg.type !== 'user') return
  turn++

  if (mode === 'crash') {
    process.stderr.write(env.FAKE_CLAUDE_STDERR ?? 'boom')
    process.exit(1)
  }
  const said = msg.message?.content?.[0]?.text ?? ''
  const marker = /\[fake:(ask|question|tool|dead|topic2|topic|subagent|stream)\]/.exec(said)?.[1]
  if (mode === 'late') {
    process.stderr.write(env.FAKE_CLAUDE_STDERR ?? 'boom')
    process.exit(1)
  }
  if (marker === 'dead') {
    process.stderr.write('Invalid API key\n  at the fake agent (line 2)\n  at the fake agent (line 3)\n')
    process.exit(1)
  }
  if (mode === 'gone') {
    process.stderr.write(`No conversation found with session ID: ${resume}`)
    process.exit(1)
  }
  if (mode === 'hang') return

  // Unique across launches, as the real CLI's message ids are: a restart must not reuse the id of an earlier reply.
  const id = `msg-${process.pid}-${turn}`
  if (marker === 'tool') {
    const toolUse = { type: 'tool_use', id: `toolu-${turn}`, name: 'Bash', input: { command: 'werk stale' } }
    out({ type: 'stream_event', event: { type: 'message_start', message: { id } } })
    out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'Bash' } } })
    out({ type: 'assistant', message: { id, content: [toolUse], usage: { input_tokens: 100, output_tokens: 20 } } })
    out({ type: 'stream_event', event: { type: 'message_delta', usage: { output_tokens: 2100 } } })
    setTimeout(() => {
      out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: toolUse.id, content: 'nothing is stale' }] } })
      out({
        type: 'assistant',
        message: { id: `${id}b`, content: [{ type: 'text', text: 'done' }], usage: { input_tokens: 100, output_tokens: 20 } },
      })
      finish()
    }, 3000)
    return
  }
  if (marker === 'subagent') {
    const callId = `toolu-${process.pid}-${turn}`
    const input = { description: '[t1] compare layouts', prompt: 'SECRET PROMPT', run_in_background: true }
    const stream = (event: unknown) => out({ type: 'stream_event', event })
    stream({ type: 'message_start', message: { id } })
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'Agent' } })
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })
    // The call stays open a while, so a test can read it as it streams.
    setTimeout(() => {
      out({ type: 'assistant', message: { id, content: [{ type: 'tool_use', id: callId, name: 'Agent', input }] } })
      const sub = (type: string, content: unknown[]) => out({ type, parent_tool_use_id: callId, message: { id: `${id}s`, content } })
      sub('assistant', [{ type: 'text', text: 'SECRET NOTE' }])
      sub('assistant', [{ type: 'tool_use', id: 'toolu-sub', name: 'Bash', input: { command: 'echo SECRET COMMAND' } }])
      sub('user', [{ type: 'tool_result', tool_use_id: 'toolu-sub', content: 'SECRET OUTPUT' }])
      out({
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          { task_id: 'agent-1', task_type: 'local_agent', description: input.description },
          { task_id: 'bash-1', task_type: 'local_bash', description: 'echo SECRET SCRIPT', parent_task_id: 'agent-1' },
        ],
      })
      out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: callId, content: 'SECRET REPORT' }] } })
      out({ type: 'assistant', message: { id: `${id}b`, content: [{ type: 'text', text: '[t1 board-layout] It runs.' }] } })
      finish()
      // The subagent writes on after the turn, as a background one does.
      setTimeout(() => sub('assistant', [{ type: 'text', text: 'SECRET LATE NOTE' }]), 4000)
    }, 1500)
    return
  }
  if (marker === 'stream') {
    const stream = (event: unknown) => out({ type: 'stream_event', event })
    stream({ type: 'message_start', message: { id } })
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } })
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '[t1 board-layout] Half of it' } })
    // The block stays open a while, so a test can read it as it streams.
    setTimeout(() => {
      out({ type: 'assistant', message: { id, content: [{ type: 'text', text: '[t1 board-layout] Half of it, and the rest.' }] } })
      finish()
    }, 1500)
    return
  }
  if (marker === 'topic' || marker === 'topic2') {
    const [tid, slug, task] = marker === 'topic' ? ['t1', 'board-layout', 'compare layouts'] : ['t2', 'retries', 'count retries']
    const call = {
      type: 'tool_use',
      id: `toolu-${process.pid}-${turn}`,
      name: 'Agent',
      input: { description: `[${tid}] ${task}`, run_in_background: true },
    }
    out({ type: 'assistant', message: { id, content: [call], usage: { input_tokens: 100, output_tokens: 20 } } })
    out({
      type: 'assistant',
      message: {
        id: `${id}b`,
        content: [{ type: 'text', text: `[${tid} ${slug}] A prototyper compares the layouts.` }],
        usage: { input_tokens: 100, output_tokens: 20 },
      },
    })
    finish()
    // Read now: a next message raises `turn` before the timer fires, and two tasks need two ids.
    const taskId = `task-${turn}`
    setTimeout(() => out({ type: 'system', subtype: 'task_notification', task_id: taskId, tool_use_id: call.id, status: 'completed' }), 300)
    return
  }
  if (mode === 'ask' || marker === 'ask' || marker === 'question') {
    waitingFor = `req-${process.pid}-${turn}`
    out({
      type: 'control_request',
      request_id: waitingFor,
      request: {
        subtype: 'can_use_tool',
        tool_name: marker === 'question' ? 'AskUserQuestion' : 'Bash',
        input:
          marker === 'question'
            ? { questions: [{ question: 'Which retry rule?', options: [{ label: 'Retry once' }, { label: 'Never retry' }] }] }
            : { command: 'curl example.com' },
        tool_use_id: `tool-${turn}`,
        permission_suggestions: env.FAKE_CLAUDE_SUGGEST ? JSON.parse(env.FAKE_CLAUDE_SUGGEST) : undefined,
      },
    })
    return
  }

  const text = msg.message?.content?.[0]?.text ?? ''
  out({
    type: 'assistant',
    message: {
      id,
      content: [{ type: 'text', text: `echo ${text.split('\n').pop()}` }],
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 3000, cache_creation_input_tokens: 400 },
    },
  })
  finish()
})
