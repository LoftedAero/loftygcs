import type { BatterySample, FlightTotals } from '../../stores/battery-history-store'

// The battery card's arithmetic and wording, kept apart from the component so
// it can be tested without rendering.

export type Tone = 'warn' | 'bad' | undefined

export const BATTERY_WINDOWS = [
  { samples: 60, label: '1 min' },
  { samples: 5 * 60, label: '5 min' },
  { samples: 15 * 60, label: '15 min' },
] as const

/** A monitor's parameter prefix: BATT_, BATT2_ to BATT9_, then BATTA_ for the tenth. */
export function battPrefix(id: number): string {
  const n = id + 1
  if (n === 1) return 'BATT_'
  if (n <= 9) return `BATT${n}_`
  return `BATT${String.fromCharCode(65 + n - 10)}_`
}

/**
 * A full high-voltage cell. Estimating against it rather than 4.2 V keeps a
 * full LiHV pack from reading as one cell more.
 */
const FULL_CELL_V = 4.35
/** The graph's voltage axis spans a LiPo's usable range, empty to full. */
const EMPTY_CELL_V = 3.3
const TOP_CELL_V = 4.2
/** What a cell averages over a discharge, for turning mAh into Wh. */
const NOMINAL_CELL_V = 3.7

export interface CellCount {
  count: number
  source: 'reported' | 'set' | 'estimated'
}

/**
 * The pack's cell count: the cells a smart battery reports, else
 * OSD_CELL_COUNT when it is set, else the fewest cells that could hold the
 * highest voltage seen. The estimate reads one cell short for a pack that was
 * connected well below half charge.
 */
export function cellCount(
  cellsV: readonly number[] | null | undefined,
  setCount: number | undefined,
  highestV: number | null,
): CellCount | null {
  if (cellsV && cellsV.length > 0) return { count: cellsV.length, source: 'reported' }
  if (setCount !== undefined && setCount > 0) return { count: Math.round(setCount), source: 'set' }
  if (highestV !== null && highestV > 2) {
    // The tolerance keeps exactly full (26.1 V for six) from rounding up a cell.
    return { count: Math.ceil(highestV / FULL_CELL_V - 1e-6), source: 'estimated' }
  }
  return null
}

/**
 * The voltage axis: a LiPo's usable range for the cell count, widened to take
 * every value and threshold drawn. Without a count, the values' own range to
 * the whole volt.
 */
export function voltageScale(
  cells: number | null,
  values: readonly number[],
  marks: readonly number[],
): { lo: number; hi: number } | null {
  const seen = [...values, ...marks].filter((v) => v > 0)
  let lo: number
  let hi: number
  if (cells) {
    lo = cells * EMPTY_CELL_V
    hi = cells * TOP_CELL_V
  } else if (values.length > 0) {
    lo = Math.floor(Math.min(...values))
    hi = Math.ceil(Math.max(...values))
  } else {
    return null
  }
  // To the tenth, with a tolerance so 6 × 3.3 is 19.8 and not 19.7.
  lo = Math.floor(Math.min(lo, ...seen) * 10 + 1e-6) / 10
  hi = Math.ceil(Math.max(hi, ...seen) * 10 - 1e-6) / 10
  if (hi - lo < 1) hi = lo + 1
  return { lo, hi }
}

/** The current axis's top: the next 1, 2 or 5 step above the highest value, at least 10 A. */
export function ampTop(max: number): number {
  if (max <= 10) return 10
  const p = Math.pow(10, Math.floor(Math.log10(max)))
  for (const m of [1, 2, 5, 10]) if (m * p >= max) return m * p
  return 10 * p
}

/** The graph's drawing box; the SVG scales it to the card's width. */
export const GRAPH_W = 300
export const GRAPH_H = 100

/**
 * Polylines through one value per sample across a window of `slots` samples,
 * the newest at the right edge; a gap in the readings breaks the line. A long
 * window is thinned to the box's width by keeping the bucket's `keep` value
 * (the lowest voltage, the highest current), so a short sag or spike shows.
 */
export function seriesLines(
  values: readonly (number | null)[],
  lo: number,
  hi: number,
  slots: number,
  keep: 'min' | 'max',
): string[] {
  const shown = values.slice(-slots)
  const step = Math.max(1, Math.ceil(slots / GRAPH_W))
  const first = slots - shown.length
  const lines: string[] = []
  let run: string[] = []
  for (let i = 0; i < shown.length; i += step) {
    const end = Math.min(i + step, shown.length)
    const bucket = shown.slice(i, end).filter((v): v is number => v !== null)
    if (bucket.length === 0) {
      if (run.length > 1) lines.push(run.join(' '))
      run = []
      continue
    }
    const v = keep === 'min' ? Math.min(...bucket) : Math.max(...bucket)
    const x = (GRAPH_W * (first + end - 1)) / Math.max(1, slots - 1)
    const y = GRAPH_H - (GRAPH_H * (Math.min(hi, Math.max(lo, v)) - lo)) / (hi - lo)
    run.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  if (run.length > 1) lines.push(run.join(' '))
  return lines
}

/** Where a voltage falls on the graph's vertical, or null off the axis. */
export function markY(v: number | undefined, lo: number, hi: number): number | null {
  if (v === undefined || v <= lo || v >= hi) return null
  return GRAPH_H - (GRAPH_H * (v - lo)) / (hi - lo)
}

/**
 * The pack's internal resistance in ohms, from how its voltage falls as
 * current rises: a least-squares fit of voltage on current and time, the time
 * term taking out the slow fall of discharge. Null without enough change in
 * current to measure, or for a fit no pack could have.
 */
export function packResistance(
  volts: readonly (number | null)[],
  amps: readonly (number | null)[],
): number | null {
  const MIN_SAMPLES = 20
  const MIN_SPREAD_A = 3
  const rows: [number, number, number][] = []
  volts.forEach((v, t) => {
    const a = amps[t]
    if (v !== null && a !== null && a !== undefined) rows.push([a, t, v])
  })
  if (rows.length < MIN_SAMPLES) return null
  const as = rows.map((r) => r[0])
  if (Math.max(...as) - Math.min(...as) < MIN_SPREAD_A) return null

  // Normal equations for v = c + r·a + d·t.
  const n = rows.length
  let sa = 0
  let st = 0
  let saa = 0
  let sat = 0
  let stt = 0
  let sv = 0
  let sav = 0
  let stv = 0
  for (const [a, t, v] of rows) {
    sa += a
    st += t
    saa += a * a
    sat += a * t
    stt += t * t
    sv += v
    sav += a * v
    stv += t * v
  }
  const det3 = (m: number[][]) =>
    m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) -
    m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) +
    m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!)
  const m = [
    [n, sa, st],
    [sa, saa, sat],
    [st, sat, stt],
  ]
  const d = det3(m)
  if (Math.abs(d) < 1e-9) return null
  const mr = [
    [n, sv, st],
    [sa, sav, sat],
    [st, stv, stt],
  ]
  const ohms = -det3(mr) / d
  return ohms > 0.0005 && ohms < 1 ? ohms : null
}

export type Efficiency =
  | { kind: 'distance'; whPer: number; mahPer: number; unit: string }
  | { kind: 'time'; watts: number; mahPerMin: number }

/** Below this ground speed the energy is spent hovering or loitering, so it is per minute. */
const MOVING_MS = 3

function rate(
  wh: number,
  mah: number,
  seconds: number,
  meters: number,
  long: { label: string; meters: number },
): Efficiency {
  if (meters / seconds >= MOVING_MS) {
    const units = meters / long.meters
    return { kind: 'distance', whPer: wh / units, mahPer: mah / units, unit: long.label }
  }
  return { kind: 'time', watts: (wh * 3600) / seconds, mahPerMin: mah / (seconds / 60) }
}

/** The last minute's samples from one monitor that measured both voltage and current. */
function lastMinute(samples: readonly BatterySample[], id: number) {
  return samples
    .slice(-60)
    .map((s) => ({ p: s.packs[id], gs: s.groundspeedMs }))
    .filter((r) => r.p && r.p.v !== null && r.p.a !== null)
    .map((r) => ({ v: r.p!.v!, a: r.p!.a!, gs: Math.max(0, r.gs) }))
}

/** The last minute's average current, or null with too little to go on. */
export function averageAmps(samples: readonly BatterySample[], id: number): number | null {
  const rows = lastMinute(samples, id)
  return rows.length >= 10 ? rows.reduce((s, r) => s + r.a, 0) / rows.length : null
}

/** The last minute: per distance while moving over the ground, else per minute. */
export function efficiencyNow(
  samples: readonly BatterySample[],
  id: number,
  long: { label: string; meters: number },
): Efficiency | null {
  const rows = lastMinute(samples, id)
  if (rows.length < 10) return null
  const wh = rows.reduce((s, r) => s + (r.v * r.a) / 3600, 0)
  const mah = rows.reduce((s, r) => s + r.a / 3.6, 0)
  const meters = rows.reduce((s, r) => s + r.gs, 0)
  return rate(wh, mah, rows.length, meters, long)
}

/** The current or last flight's average, once it has lasted ten seconds. */
export function efficiencyFlight(
  flight: FlightTotals | null,
  id: number,
  long: { label: string; meters: number },
): Efficiency | null {
  const used = flight?.packs[id]
  if (!flight || !used || flight.seconds < 10) return null
  return rate(used.wh, used.mah, flight.seconds, flight.distanceM, long)
}

export function efficiencyText(e: Efficiency): string {
  return e.kind === 'distance'
    ? `${e.whPer.toFixed(1)} Wh/${e.unit} · ${Math.round(e.mahPer)} mAh/${e.unit}`
    : `${Math.round(e.watts)} W · ${Math.round(e.mahPerMin)} mAh/min`
}

/**
 * Seconds of flight left: the vehicle's own estimate when it makes one, else
 * the charge left at the last minute's average current.
 */
export function timeLeftS(
  reported: number | null | undefined,
  leftMah: number | null,
  avgA: number | null,
): number | null {
  if (reported) return reported
  if (leftMah === null || avgA === null || avgA < 0.5) return null
  return (leftMah / (avgA * 1000)) * 3600
}

/** Energy left in Wh, at a cell's average voltage when the count is known. */
export function energyLeftWh(leftMah: number, cells: number | null, volts: number | null) {
  const v = cells ? cells * NOMINAL_CELL_V : volts
  return v ? (leftMah / 1000) * v : null
}

/** "≈ 28 min", "≈ 1 h 05 min", "< 1 min". */
export function durationText(seconds: number): string {
  const min = Math.floor(seconds / 60)
  if (min < 1) return '< 1 min'
  if (min < 60) return `≈ ${min} min`
  return `≈ ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

/** A flight's length as a clock: 4:20, 1:04:20. */
export function clockText(seconds: number): string {
  const s = Math.floor(seconds)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}

/**
 * The RPM row: each enabled sensor's reading, comma separated, a dash for one
 * with no reading. Without the parameters, the sensors that read. Null when
 * no sensor is enabled. No thousands separators, which would read as a second
 * sensor.
 */
export function rpmText(
  rpm: readonly (number | null)[],
  enabled: readonly (boolean | undefined)[],
): string | null {
  const known = enabled.some((e) => e !== undefined)
  const shown = [0, 1]
    .filter((i) => (known ? enabled[i] === true : rpm[i] != null))
    .map((i) => (rpm[i] == null ? '—' : String(Math.round(rpm[i]!))))
  return shown.length > 0 ? shown.join(', ') : null
}

/** MAV_BATTERY_CHARGE_STATE: low is a warning, critical and worse are bad. */
export function chargeTone(chargeState: number | undefined): Tone {
  if (chargeState === undefined) return undefined
  if (chargeState >= 3) return 'bad'
  return chargeState === 2 ? 'warn' : undefined
}
