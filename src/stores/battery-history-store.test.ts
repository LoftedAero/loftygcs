import { beforeEach, describe, expect, it } from 'vitest'
import {
  BATTERY_HISTORY_SAMPLES,
  batteryInput,
  clearBatteryHistory,
  recordBatterySample,
  useBatteryHistoryStore,
} from './battery-history-store'
import { useVehicleStore } from './vehicle-store'

const at = (s: number) => s * 1000
const sample = (v: number | null, a: number | null, flying: boolean, gs = 10) => ({
  packs: { 0: { v, a } },
  throttlePct: 50,
  groundspeedMs: gs,
  flying,
})

beforeEach(() => {
  clearBatteryHistory()
  useVehicleStore.getState().reset()
})

describe('battery history', () => {
  it('keeps fifteen minutes of samples', () => {
    for (let t = 0; t < BATTERY_HISTORY_SAMPLES + 10; t++) {
      recordBatterySample(sample(24, 10, false), at(t))
    }
    expect(useBatteryHistoryStore.getState().samples).toHaveLength(BATTERY_HISTORY_SAMPLES)
  })

  it('keeps the extremes since connecting, unmeasured values aside', () => {
    recordBatterySample(sample(25, 1, false), at(0))
    recordBatterySample(sample(22.4, 38, true), at(1))
    recordBatterySample(sample(23.6, null, true), at(2))
    expect(useBatteryHistoryStore.getState().extremes[0]).toEqual({
      maxV: 25,
      minV: 22.4,
      maxA: 38,
      maxW: 22.4 * 38,
    })
  })

  it('totals a flight from takeoff, keeps it after landing and restarts on the next', () => {
    recordBatterySample(sample(24, 1, false), at(0))
    for (let t = 1; t <= 10; t++) recordBatterySample(sample(24, 36, true, 20), at(t))
    let flight = useBatteryHistoryStore.getState().flight!
    expect(flight.seconds).toBe(10)
    expect(flight.distanceM).toBe(200)
    expect(flight.packs[0]!.mah).toBeCloseTo(100)
    expect(flight.packs[0]!.wh).toBeCloseTo(2.4)

    recordBatterySample(sample(24, 1, false), at(11))
    flight = useBatteryHistoryStore.getState().flight!
    expect(flight).toMatchObject({ flying: false, seconds: 10 })

    recordBatterySample(sample(24, 30, true), at(12))
    expect(useBatteryHistoryStore.getState().flight!.seconds).toBe(1)
  })

  it('does not count a stalled report as minutes of flight', () => {
    recordBatterySample(sample(24, 30, true), at(0))
    recordBatterySample(sample(24, 30, true), at(600))
    expect(useBatteryHistoryStore.getState().flight!.seconds).toBe(6)
  })

  it('reads each monitor, else the primary from SYS_STATUS', () => {
    const s = useVehicleStore.getState()
    expect(batteryInput({ ...s, batteryV: 12.4, batteryA: -1 }).packs).toEqual({
      0: { v: 12.4, a: null },
    })
    const two = batteryInput({
      ...s,
      armed: true,
      landedState: 2,
      batteries: {
        0: {
          voltageV: 23.1,
          currentA: 21,
          remainingPct: 61,
          chargeState: 1,
          cellsV: null,
          consumedMah: null,
          consumedWh: null,
          temperatureC: null,
          timeRemainingS: null,
        },
        1: {
          voltageV: null,
          currentA: -1,
          remainingPct: -1,
          chargeState: 0,
          cellsV: null,
          consumedMah: null,
          consumedWh: null,
          temperatureC: null,
          timeRemainingS: null,
        },
      },
    })
    expect(two.packs).toEqual({ 0: { v: 23.1, a: 21 } })
    expect(two.flying).toBe(true)
    expect(batteryInput({ ...s, armed: true, landedState: 1 }).flying).toBe(false)
  })
})
