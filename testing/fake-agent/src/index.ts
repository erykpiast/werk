export { type LaunchRecord, readRecords, recordPathFor } from './run.ts'
export { askEvent, parseScript, SCRIPT_ENV, type RoleScript, type Script, type Step, toolResultEvent } from './script.ts'

import { dirname, join } from 'node:path'

/** The folder that holds the fake `claude` executable. A test run puts it first in the program search list. */
export const FAKE_AGENT_BIN = join(dirname(import.meta.path), '..', 'bin')
