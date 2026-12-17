import type { ViewDef } from '@werk/headless'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs.tsx'

export interface ViewTabsProps {
  views: ViewDef[]
  /** The view in use, or none on an address that no view owns. */
  active: string | null
  /** A click on a tab. The server renders the tabs with none, and the browser adds it. */
  onOpen?: (view: ViewDef) => void
}

/** One tab for each view that the app builds, with the tab of the view in use highlighted (#ui-tabs). */
export function ViewTabs({ views, active, onOpen }: ViewTabsProps) {
  return (
    <Tabs value={active ?? ''}>
      <TabsList aria-label="Views">
        {views.map((view) => (
          <TabsTrigger key={view.id} value={view.id} onClick={() => onOpen?.(view)}>
            {view.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
