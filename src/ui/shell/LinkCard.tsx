import { useState } from 'react'
import type { RadioStatus } from '../../protocol/types'
import { connectionService, LINK_LOST_AFTER_MS } from '../../services/connection'
import { useLinkHistoryStore, type LinkSample } from '../../stores/link-history-store'
import {
  LINK_WINDOWS,
  lastHeardTone,
  percentText,
  qualityTone,
  secondsText,
  summarize,
  unframedTrouble,
  type Tone,
} from './link-figures'

// The link's recent history, opened from its reading on the app bar: packets
// received a second in green and packets lost in red, then what the link is
// doing now and the worst of the window. Lost counts frames that never arrived
// (gaps in the senders' sequence numbers) and frames that arrived corrupt;
// both are the link failing.

/** The graph's drawing box; the SVG scales it to the card's width. */
const W = 300
const H = 100

/** A scale's top: the next 1, 2 or 5 step above the highest value, at least 10. */
export function scaleTop(max: number): number {
  if (max <= 10) return 10
  const p = Math.pow(10, Math.floor(Math.log10(max)))
  for (const m of [1, 2, 5, 10]) if (m * p >= max) return m * p
  return 10 * p
}

/**
 * A line through one value per sample across a window of `slots` samples, the
 * newest at the right edge. A long window is thinned to the box's width by
 * keeping the bucket's worst second (`keep`: the lowest received, the highest
 * lost), so a short drop still shows.
 */
export function linePoints(
  values: readonly number[],
  top: number,
  slots = 60,
  keep: 'max' | 'min' = 'max',
): string {
  const shown = values.slice(-slots)
  const step = Math.max(1, Math.ceil(slots / W))
  const first = slots - shown.length
  const pts: string[] = []
  for (let i = 0; i < shown.length; i += step) {
    const end = Math.min(i + step, shown.length)
    let v = shown[i] ?? 0
    for (let j = i + 1; j < end; j++) {
      v = keep === 'max' ? Math.max(v, shown[j] ?? 0) : Math.min(v, shown[j] ?? 0)
    }
    const x = (W * (first + end - 1)) / (slots - 1)
    const y = H - (H * Math.min(v, top)) / top
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  return pts.join(' ')
}

/** Bytes a second in the unit that reads best. */
export function rateText(bytesPerS: number): string {
  if (bytesPerS < 1000) return `${Math.round(bytesPerS)} B/s`
  if (bytesPerS < 1e6) return `${(bytesPerS / 1000).toFixed(1)} kB/s`
  return `${(bytesPerS / 1e6).toFixed(2)} MB/s`
}

/** What the link carries, and on a serial line the rate it is set to. */
export function linkSpeedText(latest: LinkSample | undefined, baud: number | null): string {
  const carried = latest ? rateText(latest.bytes) : '—'
  return baud ? `${carried} · ${baud} baud` : carried
}

/**
 * The rows a telemetry radio adds, this end first, then the vehicle's. Signal
 * and noise are the radio's own 0-254 units, not dBm, so they are shown bare.
 */
export function radioRows(r: RadioStatus): [label: string, value: string, title?: string][] {
  return [
    ['Radio signal', `${r.rssi} / ${r.remrssi}`, 'This end / the vehicle end'],
    ['Fade margin', `${r.rssi - r.noise} / ${r.remrssi - r.remnoise}`, 'Signal above noise'],
    ['Radio buffer', `${r.txbuf}%`, 'Free space in the radio’s send buffer'],
    ['Radio errors', `${r.rxerrors} · ${r.fixed} fixed`],
  ]
}

function Row(props: { label: string; value: string; tone?: Tone; title?: string | undefined }) {
  return (
    <div className="bar-pop__row" title={props.title}>
      <dt>{props.label}</dt>
      <dd className={props.tone ? `link-card__val--${props.tone}` : undefined}>{props.value}</dd>
    </div>
  )
}

export default function LinkCard() {
  const all = useLinkHistoryStore((s) => s.samples)
  const [win, setWin] = useState(0)
  const { samples: slots, label } = LINK_WINDOWS[win] ?? LINK_WINDOWS[0]
  const samples = all.slice(-slots)
  const latest = all.at(-1)
  const sum = summarize(samples)
  const top = scaleTop(Math.max(0, ...samples.map((s) => Math.max(s.received, s.lost))))
  const heard = latest?.heartbeatAgeMs ?? -1
  const quality = qualityTone(sum.quality)

  return (
    <div className="link-card">
      <div className="link-card__head">
        <span
          className="link-card__quality"
          title={`Packets received out of those sent, last ${label}`}
        >
          <span className="link-card__quality-label">Link quality</span>
          <span className={quality ? `link-card__val--${quality}` : undefined}>
            {percentText(sum.quality)}
          </span>
        </span>
        <div className="link-card__windows" role="group" aria-label="Window">
          {LINK_WINDOWS.map((w, i) => (
            <button
              key={w.label}
              type="button"
              className="link-card__window"
              aria-pressed={i === win}
              onClick={() => setWin(i)}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>
      <div className="link-card__legend">
        <span className="link-card__key link-card__key--received">
          Received {latest ? `${latest.received}/s` : '—'}
        </span>
        <span
          className="link-card__key link-card__key--lost"
          title="Packets that never arrived or arrived corrupt"
        >
          Lost {latest ? `${latest.lost}/s` : '—'}
        </span>
      </div>
      <div className="link-card__plot">
        <span className="link-card__tick link-card__tick--top">{top}</span>
        <span className="link-card__tick link-card__tick--zero">0</span>
        <svg
          className="link-card__graph"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Packets a second over the last ${label}`}
        >
          <line className="link-card__grid" x1="0" y1={H / 2} x2={W} y2={H / 2} />
          {samples.length > 1 && (
            <>
              <polyline
                className="link-card__line link-card__line--received"
                points={linePoints(
                  samples.map((s) => s.received),
                  top,
                  slots,
                  'min',
                )}
              />
              <polyline
                className="link-card__line link-card__line--lost"
                points={linePoints(
                  samples.map((s) => s.lost),
                  top,
                  slots,
                )}
              />
            </>
          )}
        </svg>
      </div>
      <div className="link-card__axis">
        <span>{label} ago</span>
        <span>now</span>
      </div>
      {unframedTrouble(all) && (
        <p className="la-hint link-card__hint">Unreadable bytes arriving: check the baud rate</p>
      )}
      <dl className="bar-pop__rows link-card__rows">
        <Row label="Link speed" value={linkSpeedText(latest, connectionService.linkBaudRate())} />
        <Row
          label="Last heard"
          value={heard >= 0 ? `${secondsText(heard)} ago` : '—'}
          tone={lastHeardTone(heard, LINK_LOST_AFTER_MS)}
        />
        <Row
          label="Round trip"
          value={latest?.rttMs != null ? `${Math.round(latest.rttMs)} ms` : '—'}
        />
        {latest?.radio &&
          radioRows(latest.radio).map(([l, v, t]) => <Row key={l} label={l} value={v} title={t} />)}
      </dl>
      <dl className="bar-pop__rows link-card__rows">
        <Row
          label="Lowest rate"
          value={sum.lowest !== null ? `${sum.lowest}/s` : '—'}
          title={`The fewest packets received in one second, last ${label}`}
        />
        <Row
          label="Total lost"
          value={String(sum.lost)}
          tone={sum.lost > 0 ? 'warn' : undefined}
          title={`Last ${label}`}
        />
        <Row
          label="Longest gap"
          value={sum.longestGapMs !== null ? secondsText(sum.longestGapMs) : '—'}
          tone={
            sum.longestGapMs !== null
              ? lastHeardTone(sum.longestGapMs, LINK_LOST_AFTER_MS)
              : undefined
          }
          title={`The longest the vehicle went unheard, last ${label}`}
        />
      </dl>
    </div>
  )
}
