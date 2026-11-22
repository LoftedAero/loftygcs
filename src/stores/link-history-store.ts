import { create } from 'zustand'
import type { LinkStats, RadioStatus } from '../protocol/types'

// The link's recent history, one sample per link report (once a second), for
// the app bar's link card, which shows the last 1, 5 or 15 minutes. A report a
// second is React-state rate, not telemetry.

/** Fifteen minutes, the longest window the card offers. */
export const LINK_HISTORY_SAMPLES = 15 * 60

export interface LinkSample {
  /** Packets received in the second. */
  received: number
  /** Packets that never arrived (sequence gaps) or arrived corrupt (bad frames). */
  lost: number
  /** Bytes the link carried in the second. */
  bytes: number
  /** Bytes that framed no packet: line noise, or a baud rate that does not match. */
  unframed: number
  /** ms since the vehicle's last heartbeat at the report, or -1 before the first. */
  heartbeatAgeMs: number
  rttMs: number | null
  radio: RadioStatus | null
  /**
   * One of the first reports after the vehicle was first heard: a part second,
   * before the streams were asked for, so its rate says nothing about the link.
   */
  settling: boolean
}

/** Reports after the first heartbeat that are taken as the connection starting. */
const SETTLE_REPORTS = 3

interface LinkHistoryState {
  samples: LinkSample[]
  /** Reports since the vehicle was first heard on this connection. */
  heard: number
}

export const useLinkHistoryStore = create<LinkHistoryState>(() => ({ samples: [], heard: 0 }))

export function recordLinkStats(s: LinkStats): void {
  const heard = useLinkHistoryStore.getState().heard + (s.heartbeatAgeMs >= 0 ? 1 : 0)
  const sample: LinkSample = {
    received: s.rxCount,
    lost: s.lost + s.badFrames,
    bytes: s.rxBytes,
    unframed: s.droppedBytes,
    heartbeatAgeMs: s.heartbeatAgeMs,
    rttMs: s.rttMs,
    radio: s.radio,
    settling: heard <= SETTLE_REPORTS,
  }
  useLinkHistoryStore.setState((st) => ({
    samples: [...st.samples, sample].slice(-LINK_HISTORY_SAMPLES),
    heard,
  }))
}

/** A new connection starts a new history. */
export function clearLinkHistory(): void {
  useLinkHistoryStore.setState({ samples: [], heard: 0 })
}
