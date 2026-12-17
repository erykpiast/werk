import { expect, test } from 'bun:test'
import {
  choiceOf,
  countLines,
  defaultSettings,
  fillBand,
  fillFraction,
  MODEL_CHOICES,
  OPUS_MODEL,
  parseSettings,
  serializeSettings,
  SONNET_MODEL,
  startWindow,
  switchedSettings,
  windowFor,
} from './settings.ts'

test('the default is Sonnet with the Opus advisor at high, with an empty pie on a million-token window', () => {
  expect(defaultSettings()).toEqual({ model: SONNET_MODEL, advisor: OPUS_MODEL, effort: 'high', fill: 0, window: 1_000_000, clearFrom: 0 })
})

test('only the two pinned pairs are choices', () => {
  expect(choiceOf(SONNET_MODEL, OPUS_MODEL)?.key).toBe('sonnet')
  expect(choiceOf(OPUS_MODEL, null)?.key).toBe('opus')
  expect(choiceOf(OPUS_MODEL, undefined)?.key).toBe('opus')
  expect(choiceOf(SONNET_MODEL, null)).toBeUndefined()
  expect(choiceOf('sonnet', 'opus')).toBeUndefined()
  expect(choiceOf(OPUS_MODEL, OPUS_MODEL)).toBeUndefined()
})

test('a switch resets the effort and the window, and keeps the fill', () => {
  const sonnet = { ...defaultSettings(), effort: 'max' as const, fill: 1234, clearFrom: 5 }
  const opus = switchedSettings(sonnet, MODEL_CHOICES[1] as (typeof MODEL_CHOICES)[number])
  expect(opus).toEqual({ model: OPUS_MODEL, advisor: null, effort: 'medium', fill: 1234, window: 200_000, clearFrom: 5 })
})

test('the window before a turn reports it is a million for a million-token model and two hundred thousand otherwise', () => {
  expect(startWindow(SONNET_MODEL)).toBe(1_000_000)
  expect(startWindow(OPUS_MODEL)).toBe(200_000)
})

test('settings round trip through the file text', () => {
  const settings = { model: OPUS_MODEL, advisor: null, effort: 'xhigh' as const, fill: 900, window: 200_000, clearFrom: 12 }
  expect(parseSettings(serializeSettings(settings))).toEqual(settings)
})

test('a missing, broken or unknown file gives the default', () => {
  for (const text of [undefined, '', 'not json', '[]', 'null', JSON.stringify({ model: 'sonnet', advisor: null })])
    expect(parseSettings(text)).toEqual(defaultSettings())
})

test('a bad field of a good pair falls back by itself', () => {
  const text = JSON.stringify({ model: OPUS_MODEL, advisor: null, effort: 'loud', fill: -4, window: 'big', clearFrom: 2.7 })
  expect(parseSettings(text)).toEqual({ model: OPUS_MODEL, advisor: null, effort: 'medium', fill: 0, window: 200_000, clearFrom: 2 })
})

test('the window comes from the entry of the conversation own model, with or without the million-token mark', () => {
  expect(windowFor(SONNET_MODEL, { 'claude-sonnet-5-5[1m]': 1_000_000, [OPUS_MODEL]: 200_000 })).toBe(1_000_000)
  expect(windowFor(SONNET_MODEL, { 'claude-sonnet-5-5': 1_000_000, [OPUS_MODEL]: 200_000 })).toBe(1_000_000)
  expect(windowFor(OPUS_MODEL, { [OPUS_MODEL]: 200_000 })).toBe(200_000)
  expect(windowFor(SONNET_MODEL, { [OPUS_MODEL]: 200_000 })).toBeUndefined()
  expect(windowFor(SONNET_MODEL, undefined)).toBeUndefined()
  expect(windowFor(OPUS_MODEL, { [OPUS_MODEL]: 0 })).toBeUndefined()
})

test('the pie is blue under a third, yellow from a third and red from two thirds', () => {
  expect(fillBand(0)).toBe('blue')
  expect(fillBand(0.33)).toBe('blue')
  expect(fillBand(1 / 3)).toBe('yellow')
  expect(fillBand(0.66)).toBe('yellow')
  expect(fillBand(2 / 3)).toBe('red')
  expect(fillBand(1)).toBe('red')
})

test('the fill is clamped between empty and full', () => {
  expect(fillFraction(500, 1000)).toBe(0.5)
  expect(fillFraction(5000, 1000)).toBe(1)
  expect(fillFraction(-1, 1000)).toBe(0)
  expect(fillFraction(1, 0)).toBe(0)
})

test('lines are counted as the reader counts them', () => {
  expect(countLines('')).toBe(0)
  expect(countLines('a\n\nb\nnot json\n')).toBe(3)
})
