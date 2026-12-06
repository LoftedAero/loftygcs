import { useParamStore } from '../stores/param-store'
import { connectionService } from './connection'
import { refreshSavedMetadata } from './param-metadata'

// Keeps the saved parameter metadata current, so a vehicle first met without
// a network (at a field) still gets a recent copy for its own type. Once a
// day at launch, again when the network comes back, and on demand from the
// Parameters screen's Update button.

const LAST_KEY = 'loftgcs-pdef-refreshed'
const DAY_MS = 24 * 60 * 60 * 1000
/** Launch is busy enough; the refresh waits for it. */
const START_DELAY_MS = 10_000

function due(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(LAST_KEY) ?? 0) > DAY_MS
  } catch {
    return true
  }
}

function markDone() {
  try {
    localStorage.setItem(LAST_KEY, String(Date.now()))
  } catch {
    // Storage blocked: the next launch refreshes again, which is harmless.
  }
}

export interface MetadataUpdate {
  /** Vehicle types whose current release was downloaded and saved. */
  saved: number
  failed: number
  /** Whether the connected vehicle now has a fresh copy for its own release. */
  connected: boolean
}

/** Save every vehicle's current release, then refetch the connected vehicle's own. */
export async function updateMetadata(): Promise<MetadataUpdate> {
  const { saved, failed } = await refreshSavedMetadata()
  if (saved > 0) markDone()
  const connected = await connectionService.reloadMetadata()
  return { saved, failed, connected }
}

/** Start the background refresh; returns the stop. */
export function startMetadataSync(): () => void {
  const timer = setTimeout(() => {
    if (due()) void updateMetadata()
  }, START_DELAY_MS)
  const onOnline = () => {
    // A vehicle connected offline is on a saved or built-in copy; its own
    // release can come now.
    if (useParamStore.getState().metadataSource?.origin !== 'downloaded') {
      void connectionService.reloadMetadata()
    }
    if (due()) void refreshSavedMetadata().then((r) => r.saved > 0 && markDone())
  }
  window.addEventListener('online', onOnline)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('online', onOnline)
  }
}
