import { useState } from 'react'
import { SENSOR_BITS } from '../../protocol/sensors'
import { useBatteryHistoryStore } from '../../stores/battery-history-store'
import { useParamStore } from '../../stores/param-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useVehicleStore } from '../../stores/vehicle-store'
import { longDistance } from '../../units'
import {
  BATTERY_WINDOWS,
  GRAPH_H,
  GRAPH_W,
  ampTop,
  averageAmps,
  battPrefix,
  cellCount,
  chargeTone,
  clockText,
  durationText,
  efficiencyFlight,
  efficiencyNow,
  efficiencyText,
  energyLeftWh,
  markY,
  packResistance,
  rpmText,
  seriesLines,
  timeLeftS,
  voltageScale,
  type Tone,
} from './battery-figures'

// The battery in detail, opened from its reading on the app bar: voltage and
// current over the last 1, 5 or 15 minutes on their own axes, then what the
// pack is doing now, how efficiently it is being used, and the extremes since
// connecting. Each monitor is shown on its own, picked when there are two.

const isNum = (v: number | null | undefined): v is number => v !== null && v !== undefined

function Row(props: {
  label: string
  value: string
  tone?: Tone
  title?: string | undefined
  dim?: string | undefined
}) {
  return (
    <div className="bar-pop__row" title={props.title}>
      <dt>{props.label}</dt>
      <dd className={props.tone ? `batt-card__val--${props.tone}` : undefined}>
        {props.value}
        {props.dim && <span className="batt-card__dim"> · {props.dim}</span>}
      </dd>
    </div>
  )
}

const fmt = (v: number, decimals: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

/** RPMn_TYPE (RPM_TYPE before 4.2 for the first) set, unset, or not downloaded. */
function rpmEnabled(entries: ReadonlyMap<string, { value: number }>, n: 1 | 2) {
  const t = entries.get(`RPM${n}_TYPE`) ?? (n === 1 ? entries.get('RPM_TYPE') : undefined)
  return t === undefined ? undefined : t.value > 0
}

export default function BatteryCard() {
  const samples = useBatteryHistoryStore((s) => s.samples)
  const extremes = useBatteryHistoryStore((s) => s.extremes)
  const flight = useBatteryHistoryStore((s) => s.flight)
  const batteries = useVehicleStore((s) => s.batteries)
  const primaryPct = useVehicleStore((s) => s.batteryPct)
  const throttle = useVehicleStore((s) => s.throttlePct)
  const rpm = useVehicleStore((s) => s.rpm)
  const present = useVehicleStore((s) => s.sensorsPresent)
  const entries = useParamStore((s) => s.entries)
  const units = usePreferencesStore((s) => s.units)
  const [win, setWin] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)

  const latest = samples.at(-1)
  const ids = Object.keys(latest?.packs ?? {})
    .map(Number)
    .sort((a, b) => a - b)
  if (!latest || ids.length === 0) {
    return (
      <div className="batt-card">
        <p className="bar-pop__note">
          {(present & SENSOR_BITS.battery) !== 0 ? 'Waiting for the battery' : 'No battery monitor'}
        </p>
      </div>
    )
  }

  const id = picked !== null && ids.includes(picked) ? picked : ids[0]!
  const reading = batteries[id]
  const pctOf = (n: number) => batteries[n]?.remainingPct ?? (n === 0 ? primaryPct : -1)
  const pct = pctOf(id)
  const { samples: slots, label } = BATTERY_WINDOWS[win] ?? BATTERY_WINDOWS[0]
  const shown = samples.slice(-slots)
  const volts = shown.map((s) => s.packs[id]?.v ?? null)
  const amps = shown.map((s) => s.packs[id]?.a ?? null)
  const now = latest.packs[id] ?? { v: null, a: null }
  const ext = extremes[id]

  const param = (field: string) => entries.get(battPrefix(id) + field)?.value
  const low = param('LOW_VOLT')
  const crit = param('CRT_VOLT')
  const capacity = param('CAPACITY')
  const cells = cellCount(reading?.cellsV, entries.get('OSD_CELL_COUNT')?.value, ext?.maxV ?? null)
  const marks = [low, crit].filter((v): v is number => v !== undefined && v > 0)
  const scale = voltageScale(cells?.count ?? null, volts.filter(isNum), marks)
  const top = ampTop(Math.max(0, ...amps.filter(isNum)))
  const lowY = scale ? markY(low, scale.lo, scale.hi) : null
  const critY = scale ? markY(crit, scale.lo, scale.hi) : null

  const consumedMah = reading?.consumedMah ?? null
  const leftMah =
    capacity !== undefined && capacity > 0 && consumedMah !== null
      ? Math.max(0, capacity - consumedMah)
      : null
  const left = timeLeftS(reading?.timeRemainingS, leftMah, averageAmps(samples, id))
  const long = longDistance(units.distance)
  const effNow = efficiencyNow(samples, id, long)
  const effFlight = efficiencyFlight(flight, id, long)
  const leftWh = leftMah !== null ? energyLeftWh(leftMah, cells?.count ?? null, now.v) : null
  const range = effNow?.kind === 'distance' && leftWh !== null ? leftWh / effNow.whPer : null
  const ohms = packResistance(volts, amps)
  const resting = ohms !== null && isNum(now.v) && isNum(now.a) ? now.v + now.a * ohms : null
  const rpmRow = rpmText(rpm, [rpmEnabled(entries, 1), rpmEnabled(entries, 2)])
  const cellsV = reading?.cellsV ?? null
  const lowest = cellsV ? Math.min(...cellsV) : null

  const v = (x: number | null | undefined) => (isNum(x) ? `${fmt(x, 2)} V` : '—')
  const a = (x: number | null | undefined) => (isNum(x) ? `${fmt(x, 1)} A` : '—')
  const watts = isNum(now.v) && isNum(now.a) ? `${fmt(now.v * now.a, 0)} W` : null

  return (
    <div className="batt-card">
      {ids.length > 1 && (
        <div className="batt-card__packs" role="group" aria-label="Battery">
          {ids.map((n) => (
            <button
              key={n}
              type="button"
              className="batt-card__pack"
              aria-pressed={n === id}
              onClick={() => setPicked(n)}
            >
              Battery {n + 1}
              {pctOf(n) >= 0 ? ` · ${Math.round(pctOf(n))}%` : ''}
            </button>
          ))}
        </div>
      )}
      <div className="batt-card__head">
        <span className="batt-card__remaining">
          <span className="batt-card__remaining-label">Remaining</span>
          <span
            className={
              chargeTone(reading?.chargeState)
                ? `batt-card__val--${chargeTone(reading?.chargeState)}`
                : undefined
            }
          >
            {pct >= 0 ? `${Math.round(pct)}%` : '—'}
          </span>
        </span>
        <div className="batt-card__windows" role="group" aria-label="Window">
          {BATTERY_WINDOWS.map((w, i) => (
            <button
              key={w.label}
              type="button"
              className="batt-card__window"
              aria-pressed={i === win}
              onClick={() => setWin(i)}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>
      <div className="batt-card__legend">
        <span className="batt-card__key batt-card__key--volts">Voltage {v(now.v)}</span>
        <span className="batt-card__key batt-card__key--amps">Current {a(now.a)}</span>
        {watts && <span className="batt-card__power">{watts}</span>}
      </div>
      {scale && (
        <>
          <div className="batt-card__plot">
            <span className="batt-card__tick batt-card__tick--volts batt-card__tick--top">
              {fmt(scale.hi, 1)} V
            </span>
            <span className="batt-card__tick batt-card__tick--volts batt-card__tick--bottom">
              {fmt(scale.lo, 1)} V
            </span>
            <span className="batt-card__tick batt-card__tick--amps batt-card__tick--top">
              {top} A
            </span>
            <span className="batt-card__tick batt-card__tick--amps batt-card__tick--bottom">
              0 A
            </span>
            <svg
              className="batt-card__graph"
              viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Voltage and current over the last ${label}`}
            >
              <line
                className="batt-card__grid"
                x1="0"
                y1={GRAPH_H / 2}
                x2={GRAPH_W}
                y2={GRAPH_H / 2}
              />
              {lowY !== null && (
                <line
                  className="batt-card__mark batt-card__mark--low"
                  x1="0"
                  y1={lowY}
                  x2={GRAPH_W}
                  y2={lowY}
                />
              )}
              {critY !== null && (
                <line
                  className="batt-card__mark batt-card__mark--crit"
                  x1="0"
                  y1={critY}
                  x2={GRAPH_W}
                  y2={critY}
                />
              )}
              {seriesLines(amps, 0, top, slots, 'max').map((pts, i) => (
                <polyline
                  key={`a${i}`}
                  className="batt-card__line batt-card__line--amps"
                  points={pts}
                />
              ))}
              {seriesLines(volts, scale.lo, scale.hi, slots, 'min').map((pts, i) => (
                <polyline
                  key={`v${i}`}
                  className="batt-card__line batt-card__line--volts"
                  points={pts}
                />
              ))}
            </svg>
          </div>
          <div className="batt-card__axis">
            <span>{label} ago</span>
            <span className="batt-card__marks">
              {lowY !== null && (
                <span
                  className="batt-card__mark-key batt-card__mark-key--low"
                  title={`${battPrefix(id)}LOW_VOLT`}
                >
                  Low {fmt(low!, 1)} V
                </span>
              )}
              {critY !== null && (
                <span
                  className="batt-card__mark-key batt-card__mark-key--crit"
                  title={`${battPrefix(id)}CRT_VOLT`}
                >
                  Critical {fmt(crit!, 1)} V
                </span>
              )}
            </span>
            <span>now</span>
          </div>
        </>
      )}

      <dl className="bar-pop__rows batt-card__rows">
        <Row label="Throttle" value={`${Math.round(throttle)}%`} />
        {cells && isNum(now.v) && <Row label="Per cell" value={v(now.v / cells.count)} />}
        {cells && (
          <Row
            label="Cells"
            value={`${cells.count}S`}
            dim={cells.source}
            title={
              cells.source === 'reported'
                ? 'The battery reports each cell'
                : cells.source === 'set'
                  ? 'OSD_CELL_COUNT'
                  : 'From the highest voltage since connecting; OSD_CELL_COUNT sets it'
            }
          />
        )}
        {cellsV && (
          <div className="batt-card__cells">
            {cellsV.map((c, i) => (
              <span
                key={i}
                className={`batt-card__cell${c === lowest ? ' batt-card__cell--lowest' : ''}`}
              >
                {fmt(c, 2)}
                <span className="batt-card__cell-n">Cell {i + 1}</span>
              </span>
            ))}
          </div>
        )}
        {cellsV && lowest !== null && (
          <Row
            label="Lowest cell"
            value={v(lowest)}
            dim={`spread ${fmt(Math.max(...cellsV) - lowest, 2)} V`}
          />
        )}
        {isNum(reading?.temperatureC) && (
          <Row label="Temperature" value={`${fmt(reading.temperatureC, 0)} °C`} />
        )}
        {consumedMah !== null && (
          <Row
            label="Consumed"
            value={`${fmt(consumedMah, 0)} mAh`}
            dim={isNum(reading?.consumedWh) ? `${fmt(reading.consumedWh, 1)} Wh` : undefined}
          />
        )}
        {leftMah !== null && (
          <Row
            label="Left"
            value={`${fmt(leftMah, 0)} of ${fmt(capacity!, 0)} mAh`}
            title={`${battPrefix(id)}CAPACITY less what has been consumed`}
          />
        )}
        {left !== null && (
          <Row
            label="Time left"
            value={durationText(left)}
            title={
              reading?.timeRemainingS
                ? 'The vehicle’s estimate'
                : 'What is left at the last minute’s average current'
            }
          />
        )}
        {rpmRow && <Row label="RPM" value={rpmRow} title="RPM sensors 1 and 2" />}
      </dl>

      {(effNow || effFlight || range !== null || ohms !== null) && (
        <section className="batt-card__section" aria-label="Efficiency">
          <h3 className="batt-card__title">Efficiency</h3>
          <dl className="bar-pop__rows">
            {effNow && <Row label="Now" value={efficiencyText(effNow)} title="The last minute" />}
            {effFlight && (
              <Row
                label="Since takeoff"
                value={efficiencyText(effFlight)}
                title={flight?.flying ? 'This flight' : 'The last flight'}
              />
            )}
            {range !== null && (
              <Row
                label="Range left"
                value={`≈ ${fmt(range, 0)} ${long.label}`}
                title="The energy left at the last minute’s efficiency"
              />
            )}
            {ohms !== null && (
              <Row
                label="Pack resistance"
                value={`${fmt(ohms * 1000, 0)} mΩ`}
                dim={cells ? `${fmt((ohms * 1000) / cells.count, 1)} mΩ a cell` : undefined}
                title={`From how far the voltage drops per amp, last ${label}`}
              />
            )}
            {resting !== null && (
              <Row label="Resting voltage" value={v(resting)} title="The voltage with no load" />
            )}
          </dl>
        </section>
      )}

      {ext && (
        <section className="batt-card__section" aria-label="Since connecting">
          <h3 className="batt-card__title">Since connecting</h3>
          <dl className="bar-pop__rows">
            <Row label="Highest voltage" value={v(ext.maxV)} />
            <Row label="Lowest voltage" value={v(ext.minV)} />
            <Row label="Highest current" value={a(ext.maxA)} />
            {isNum(ext.maxW) && <Row label="Peak power" value={`${fmt(ext.maxW, 0)} W`} />}
            <Row
              label="Flight time"
              value={flight ? clockText(flight.seconds) : '—'}
              title={flight?.flying ? 'This flight' : 'The last flight'}
            />
          </dl>
        </section>
      )}
    </div>
  )
}
