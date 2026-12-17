import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { OPUS_MODEL, SONNET_MODEL } from '@werk/chat'
import { claudeArgs, userMessageLine } from '@werk/harness-claude-code'
import { ROLE_ENV } from '@werk/harness-port'
import type { MapState } from '@werk/map'
import { createLocalRunner } from '@werk/runner-local'
import type { Runner } from '@werk/runner-port'
import { agentLaunch, writeLauncher } from './agent-launch.ts'
import { mapPaths } from './mapfolder.ts'
import { type ReviewRecord, reviewPrompt } from './review-live.ts'

/** The role of the stale-card reviewer. */
export const REVIEWER_ROLE = 'reviewer'

/** The model of the reviewer is fixed for its role and never follows the chat (#map-review-model). */
export const REVIEWER_SETTINGS = { model: SONNET_MODEL, advisor: OPUS_MODEL, effort: 'high', permissionMode: 'auto' } as const

/** What the reviewer may do with no question: werk's own command. A call its engine cannot settle is denied at once (#map-review-asks). */
export const REVIEWER_TOOLS = ['Bash(werk:*)']

export interface ReviewStarter {
  /**
   * Starts a reviewer for the cards that an amend of `changed` marked, as a detached one-shot process, and returns once it is placed (#map-review-start).
   * It never throws: a start that fails is written to the reviewer's output file, and the accept that asked for it stands.
   */
  start(changed: string, cards: string[]): Promise<void>
}

export interface ReviewOptions {
  runner?: Runner
  /** The agent program. It is found on the program search list. */
  command?: string
  /** Called when the reviewer's process ends, so that a page reads the card again. */
  onEnd?: () => void
}

/**
 * The reviewer is one run of the agent program with its input from a file and its output appended to a file, both in the map folder. The agent
 * program reads the message, answers, and exits at the end of its input; the closed input denies any ask it cannot settle.
 */
export function createReviewStarter(root: string, readMap: () => Promise<MapState>, options: ReviewOptions = {}): ReviewStarter {
  const runner = options.runner ?? createLocalRunner()
  const command = options.command ?? 'claude'
  const paths = mapPaths(root)
  return {
    async start(changed, cards) {
      try {
        mkdirSync(paths.folder, { recursive: true })
        const launch = agentLaunch(root, await readMap(), writeLauncher(root))
        const args = claudeArgs({
          permissionMode: REVIEWER_SETTINGS.permissionMode,
          allowedTools: REVIEWER_TOOLS,
          model: REVIEWER_SETTINGS.model,
          advisor: REVIEWER_SETTINGS.advisor,
          effort: REVIEWER_SETTINGS.effort,
          ...(launch.appendSystemPrompt === undefined ? {} : { appendSystemPrompt: launch.appendSystemPrompt }),
          ...(launch.agents === undefined ? {} : { agents: launch.agents }),
        })
        writeFileSync(paths.reviewInput, userMessageLine(reviewPrompt(changed, cards)))
        const proc = await runner.start({
          cmd: ['sh', '-c', 'in=$1; out=$2; shift 2; exec "$@" <"$in" >>"$out" 2>&1', 'sh', paths.reviewInput, paths.reviewLog, command, ...args],
          cwd: root,
          env: { ...launch.env, [ROLE_ENV]: REVIEWER_ROLE },
          background: true,
        })
        const record: ReviewRecord = { cards, pid: proc.pid, at: new Date().toISOString() }
        // A later start replaces the record (#map-review-live).
        writeFileSync(paths.reviewLive, JSON.stringify(record))
        void proc.exited.then(() => options.onEnd?.())
      } catch (error) {
        appendFileSync(paths.reviewLog, `the reviewer did not start: ${(error as Error).message}\n`)
      }
    },
  }
}
