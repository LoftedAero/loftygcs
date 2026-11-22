// What the link card says about the samples it shows: pure, so it is tested
// without a link.

import type { LinkSample } from '../../stores/link-history-store'

/** The card's windows, in samples (one a second). */
export const LINK_WINDOWS = [
  { samples: 60, label: '1 min' },
  { samples: 5 * 60, label: '5 min' },
  { samples: 15 * 60, label: '15 min' },
] as const

export type Tone = 'warn' | 'bad' | undefined

export interface LinkSummary {
  /** Received over received and lost, 0-1, or null with nothing counted. */
  quality: number | null
  lost: number
  /** The lowest packet rate in the window, once the connection had started. */
  lowest: number | null
  /** The longest the vehicle went unheard, as the reports saw it. */
  longestGapMs: number | null
}

export function summarize(samples: readonly LinkSample[]): LinkSummary {
  let received = 0
  let lost = 0
  let lowest: number | null = null
  let gap: number | null = null
  for (const s of samples) {
    received += s.received
    lost += s.lost
    // Before the vehicle was heard, and while the connection starts, the rate
    // says nothing about the link.
    if (s.heartbeatAgeMs < 0 || s.settling) continue
    lowest = lowest === null ? s.received : Math.min(lowest, s.received)
    gap = gap === null ? s.heartbeatAgeMs : Math.max(gap, s.heartbeatAgeMs)
  }
  return {
    quality: received + lost > 0 ? received / (received + lost) : null,
    lost,
    lowest,
    longestGapMs: gap,
  }
}

/** Under 98% the link is dropping enough to notice; under 90% it is failing. */
export function qualityTone(q: number | null): Tone {
  if (q === null) return undefined
  return q < 0.9 ? 'bad' : q < 0.98 ? 'warn' : undefined
}

/** Halfway to the app's link-lost point is a warning; past it, the link is lost. */
export function lastHeardTone(ageMs: number, lostAfterMs: number): Tone {
  if (ageMs < 0) return undefined
  return ageMs >= lostAfterMs ? 'bad' : ageMs >= lostAfterMs / 2 ? 'warn' : undefined
}

/** Seconds checked for unframed bytes. */
const UNFRAMED_WINDOW = 10
/** A share of the bytes framing nothing that is more than a stray glitch. */
const UNFRAMED_SHARE = 0.05
const UNFRAMED_MIN_BYTES = 100

/**
 * Whether the last few seconds carried bytes that framed nothing in more than
 * passing amounts: line noise, or a serial port at the wrong baud rate.
 */
export function unframedTrouble(samples: readonly LinkSample[]): boolean {
  const recent = samples.slice(-UNFRAMED_WINDOW)
  let bytes = 0
  let unframed = 0
  for (const s of recent) {
    bytes += s.bytes
    unframed += s.unframed
  }
  return unframed >= UNFRAMED_MIN_BYTES && unframed > bytes * UNFRAMED_SHARE
}

export function percentText(q: number | null): string {
  if (q === null) return '—'
  return q >= 0.999 ? '100%' : `${(q * 100).toFixed(1)}%`
}

export function secondsText(ms: number): string {
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`
}
