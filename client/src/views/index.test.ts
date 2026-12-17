import { expect, test } from 'bun:test'
import { builtViews } from './index.ts'

test('the map and the board are the views that are built, and the tabs and addresses follow from them', () => {
  expect(builtViews.views()).toEqual([
    { id: 'map', label: 'Map' },
    { id: 'board', label: 'Board', addresses: 'tickets', island: true },
  ])
})
