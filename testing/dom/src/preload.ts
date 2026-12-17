import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { restoreGlobals, snapshotGlobals } from './runtime-globals.ts'

// One DOM for the whole run, registered before any test file loads (#how-test-globals). Server tests share the
// process, so the runtime's own network, stream and timer globals go back right after the registration.
if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
  const saved = snapshotGlobals()
  GlobalRegistrator.register({ url: 'http://localhost/' })
  restoreGlobals(saved)
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
}
