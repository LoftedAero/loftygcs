import { create } from 'zustand'
import type { VehicleSnapshot } from './vehicle-store'

// The batteries' recent history for the app bar's battery card: one sample a
// second (taken on the link report) for the 1, 5 and 15 minute graphs, the
// extremes since connecting, and the totals of the current or last flight.
// A sample a second is React-state rate, not telemetry.

/** Fifteen minutes, the longest window the card offers. */
export const BATTERY_HISTORY_SAMPLES = 15 * 60

/** MAV_LANDED_STATE_ON_GROUND. */
const ON_GROUND = 1

/** One monitor at one moment; null where it measures nothing. */
export interface PackSample {
  v: number | null
  a: number | null
}

export interface BatterySample {
  /** Keyed by monitor instance: 0 is BATT_, 1 is BATT2_. */
  packs: Record<number, PackSample>
  throttlePct: number
  groundspeedMs: number
}

/** The highest and lowest seen from one monitor since connecting; null until seen. */
export interface PackExtremes {
  maxV: number | null
  minV: number | null
  maxA: number | null
  maxW: number | null
}

/** What the current flight, or the last one, has used. */
export interface FlightTotals {
  flying: boolean
  seconds: number
  distanceM: number
  packs: Record<number, { wh: number; mah: number }>
}

export interface BatteryInput {
  packs: Record<number, PackSample>
  throttlePct: number
  groundspeedMs: number
  flying: boolean
}

interface BatteryHistoryState {
  samples: BatterySample[]
  extremes: Record<number, PackExtremes>
  /** Null until the first takeoff on this connection. */
  flight: FlightTotals | null
  lastAt: number | null
}

const EMPTY: BatteryHistoryState = { samples: [], extremes: {}, flight: null, lastAt: null }

export const useBatteryHistoryStore = create<BatteryHistoryState>(() => EMPTY)

/**
 * Each monitor's reading from a vehicle snapshot. BATTERY_STATUS names every
 * monitor; a vehicle that sends only SYS_STATUS has its primary as monitor 0.
 */
export function batteryInput(s: VehicleSnapshot): BatteryInput {
  const packs: Record<number, PackSample> = {}
  for (const [id, b] of Object.entries(s.batteries)) {
    if (b.voltageV === null) continue
    packs[Number(id)] = { v: b.voltageV, a: b.currentA < 0 ? null : b.currentA }
  }
  if (Object.keys(packs).length === 0 && s.batteryV > 0) {
    packs[0] = { v: s.batteryV, a: s.batteryA < 0 ? null : s.batteryA }
  }
  return {
    packs,
    throttlePct: s.throttlePct,
    groundspeedMs: s.groundspeedMs,
    // Without EXTENDED_SYS_STATE (landed state 0), armed is taken as flying.
    flying: s.armed && s.landedState !== ON_GROUND,
  }
}

function widen(prev: PackExtremes | undefined, p: PackSample): PackExtremes {
  const e = prev ?? { maxV: null, minV: null, maxA: null, maxW: null }
  const max = (a: number | null, b: number | null) =>
    b === null ? a : a === null ? b : Math.max(a, b)
  const min = (a: number | null, b: number | null) =>
    b === null ? a : a === null ? b : Math.min(a, b)
  const w = p.v !== null && p.a !== null ? p.v * p.a : null
  return {
    maxV: max(e.maxV, p.v),
    minV: min(e.minV, p.v),
    maxA: max(e.maxA, p.a),
    maxW: max(e.maxW, w),
  }
}

export function recordBatterySample(input: BatteryInput, at = Date.now()): void {
  const st = useBatteryHistoryStore.getState()
  // The report is once a second; a stall is not counted as flight.
  const dt = st.lastAt === null ? 1 : Math.min(5, Math.max(0, (at - st.lastAt) / 1000))

  const extremes = { ...st.extremes }
  for (const [id, p] of Object.entries(input.packs)) {
    if (p.v !== null && p.v <= 0) continue
    extremes[Number(id)] = widen(extremes[Number(id)], p)
  }

  let flight = st.flight
  if (input.flying) {
    // A takeoff starts new totals; landing keeps them for the card to show.
    const base: FlightTotals =
      flight && flight.flying ? flight : { flying: true, seconds: 0, distanceM: 0, packs: {} }
    const packs = { ...base.packs }
    for (const [id, p] of Object.entries(input.packs)) {
      if (p.v === null || p.a === null) continue
      const prev = packs[Number(id)] ?? { wh: 0, mah: 0 }
      packs[Number(id)] = {
        wh: prev.wh + (p.v * p.a * dt) / 3600,
        mah: prev.mah + (p.a * dt) / 3.6,
      }
    }
    flight = {
      flying: true,
      seconds: base.seconds + dt,
      distanceM: base.distanceM + Math.max(0, input.groundspeedMs) * dt,
      packs,
    }
  } else if (flight?.flying) {
    flight = { ...flight, flying: false }
  }

  const sample: BatterySample = {
    packs: input.packs,
    throttlePct: input.throttlePct,
    groundspeedMs: input.groundspeedMs,
  }
  useBatteryHistoryStore.setState({
    samples: [...st.samples, sample].slice(-BATTERY_HISTORY_SAMPLES),
    extremes,
    flight,
    lastAt: at,
  })
}

/** A new connection starts a new history. */
export function clearBatteryHistory(): void {
  useBatteryHistoryStore.setState(EMPTY)
}
