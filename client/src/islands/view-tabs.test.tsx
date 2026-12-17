import { afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ViewTabs } from './view-tabs.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(element))
  return host
}

const views = [
  { id: 'map', label: 'Map' },
  { id: 'board', label: 'Board' },
]

test('each view has a tab, and the view in use is the selected one', () => {
  const host = mount(<ViewTabs views={views} active="board" />)
  const tabs = [...host.querySelectorAll('[role="tab"]')]
  expect(tabs.map((tab) => tab.textContent)).toEqual(['Map', 'Board'])
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true'])
})

test('a click on a tab opens that view, the selected tab included', () => {
  const opened: string[] = []
  const host = mount(<ViewTabs views={views} active="map" onOpen={(view) => opened.push(view.id)} />)
  const tabs = [...host.querySelectorAll<HTMLElement>('[role="tab"]')]
  act(() => tabs[0]?.click())
  act(() => tabs[1]?.click())
  expect(opened).toEqual(['map', 'board'])
})

test('an address that no view owns selects no tab', () => {
  const host = mount(<ViewTabs views={views} active={null} />)
  expect(host.querySelectorAll('[aria-selected="true"]')).toHaveLength(0)
})
