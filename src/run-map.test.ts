/** The run map: every step has a place on it. See #ui-board. */
import { describe, expect, test } from 'bun:test'
import { mapHTML, mapParts, nowHTML, progressHTML, stageId, stageSection, stageSteps } from '../web/run-map.js'
import { foldRunView, STEP_IDS } from './run-view.ts'
import { busy, evidence, input, logs } from './testing/run-fixture.ts'

const map = foldRunView(input(busy(), { evidence }))

describe('the map', () => {
  test('every step of the pipeline has one box', () => {
    const html = mapHTML(map, 'build.merge')
    for (const id of STEP_IDS) expect(html.split(`data-node="${id}"`)).toHaveLength(2)
    expect(html).toMatch(/class="mbox s-done sel[^"]*" data-nav="build.merge"/)
    expect(html).toContain('not built')
  })

  test('every step is in one stage table', () => {
    const all = map.stages.flatMap((g) => stageSteps(map, g.id).map((s) => s.id))
    expect([...all].sort()).toEqual([...STEP_IDS].sort())
    for (const g of map.stages) {
      const section = stageSection(map, g.id)
      expect(section.name).toBe(g.name)
      expect(section.main).toContain('<table')
    }
  })

  test('the closed map is one line with each stage, the open one marked', () => {
    expect(stageId(map, 'end.g2')).toBe('gates')
    expect(stageId(map, 'loop.gap')).toBe('loop')
    expect(stageId(map, 'val.run')).toBe('val')
    expect(stageId(map, 'loop')).toBe('loop')
    expect(mapParts(map, 'val.run')).toContain('<em class="on"><i class="s-run sdot"></i>Final held-out run</em>')
  })

  test('with no drawer it says what runs and what waits, and a parked ticket opens its ticket', () => {
    const html = nowHTML(map)
    expect(html).toContain('data-ticket="v0/03"')
    expect(html).toContain('data-nav="val.run"')
    const empty = nowHTML(foldRunView(input(logs())))
    expect(empty).toContain('Nothing runs.')
    expect(empty).toContain('Nothing waits for you.')
  })

  test('the progress bar shows nothing for a run with no step', () => {
    expect(progressHTML(undefined)).toBe('')
    expect(progressHTML({ total: 4, counts: { pass: 1, fail: 1 } } as never, 'x')).toContain(
      '<span class="x"><i class="pass" style="width:25%">',
    )
  })
})
