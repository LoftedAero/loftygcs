import { create } from 'zustand'
import type { LinkStats } from '../protocol/types'

// The link's last minute, one sample per link report (once a second), for the
// app bar's link card. A report a second is React-state rate, not telemetry.

export const LINK_HISTORY_SAMPLES = 60

export interface LinkSample {
  /** Packets received in the second. */
  received: number
  /** Packets that never arrived (sequence gaps) or arrived corrupt (bad frames). */
  lost: number
  /** Bytes the link carried in the second. */
  bytes: number
}

interface LinkHistoryState {
  samples: LinkSample[]
}

export const useLinkHistoryStore = create<LinkHistoryState>(() => ({ samples: [] }))

export function recordLinkStats(s: LinkStats): void {
  const sample: LinkSample = { received: s.rxCount, lost: s.lost + s.badFrames, bytes: s.rxBytes }
  useLinkHistoryStore.setState((st) => ({
    samples: [...st.samples, sample].slice(-LINK_HISTORY_SAMPLES),
  }))
}

/** A new connection starts a new history. */
export function clearLinkHistory(): void {
  useLinkHistoryStore.setState({ samples: [] })
}
