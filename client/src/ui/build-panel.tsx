import { BuildControl, PlanningMarker } from './build-control.tsx'
import { cardPanels } from './panels.ts'

// A decided card carries the Build or Resume control, and a card whose plan runs carries the planning marker (#ui-build-button, #ui-board-plan).
cardPanels.register({
  id: 'planning',
  slot: 'inside',
  order: 15,
  render: ({ build }) =>
    build?.planning && (
      <div className="mt-3">
        <PlanningMarker plan={build.planning} />
      </div>
    ),
})
cardPanels.register({
  id: 'build',
  slot: 'inside',
  order: 20,
  render: ({ build }) =>
    build && (
      <div className="mt-3">
        <BuildControl offer={build} />
      </div>
    ),
})
