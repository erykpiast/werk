import { expect, test } from 'bun:test'
import { builtViews } from './index.ts'

test('the map is the one view that is built, and its address is /map', () => {
  expect(builtViews.views()).toEqual([{ id: 'map', label: 'Map' }])
})
