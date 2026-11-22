import { connectionService } from '../../services/connection'
import {
  LINK_HISTORY_SAMPLES,
  useLinkHistoryStore,
  type LinkSample,
} from '../../stores/link-history-store'

// The link's last minute, opened from its reading on the app bar: packets
// received a second in green and packets lost in red, then the link's speed.
// Lost counts frames that never arrived (gaps in the senders' sequence
// numbers) and frames that arrived corrupt; both are the link failing.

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

/** A line through one value per sample, the newest at the right edge. */
export function linePoints(values: readonly number[], top: number): string {
  const n = values.length
  return values
    .map((v, i) => {
      const slot = LINK_HISTORY_SAMPLES - n + i
      const x = (W * slot) / (LINK_HISTORY_SAMPLES - 1)
      const y = H - (H * Math.min(v, top)) / top
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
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

export default function LinkCard() {
  const samples = useLinkHistoryStore((s) => s.samples)
  const latest = samples.at(-1)
  const top = scaleTop(Math.max(0, ...samples.map((s) => Math.max(s.received, s.lost))))
  const received = samples.map((s) => s.received)
  const lost = samples.map((s) => s.lost)

  return (
    <div className="link-card">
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
          aria-label="Packets a second over the last minute"
        >
          <line className="link-card__grid" x1="0" y1={H / 2} x2={W} y2={H / 2} />
          {samples.length > 1 && (
            <>
              <polyline
                className="link-card__line link-card__line--received"
                points={linePoints(received, top)}
              />
              <polyline
                className="link-card__line link-card__line--lost"
                points={linePoints(lost, top)}
              />
            </>
          )}
        </svg>
      </div>
      <div className="link-card__axis">
        <span>1 min ago</span>
        <span>now</span>
      </div>
      <dl className="bar-pop__rows link-card__speed">
        <div className="bar-pop__row">
          <dt>Link speed</dt>
          <dd>{linkSpeedText(latest, connectionService.linkBaudRate())}</dd>
        </div>
      </dl>
    </div>
  )
}
