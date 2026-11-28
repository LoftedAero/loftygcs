import { describe, expect, it } from 'vitest'
import type { BatterySample } from '../../stores/battery-history-store'
import {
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
} from './battery-figures'

const KM = { label: 'km', meters: 1000 }
const MI = { label: 'mi', meters: 1609.344 }

/** A minute of one pack at a steady load and speed. */
function steady(v: number, a: number, gs: number, n = 60): BatterySample[] {
  return Array.from({ length: n }, () => ({
    packs: { 0: { v, a } },
    throttlePct: 50,
    groundspeedMs: gs,
  }))
}

describe('battery figures', () => {
  it('names each monitor’s parameters', () => {
    expect(battPrefix(0)).toBe('BATT_')
    expect(battPrefix(1)).toBe('BATT2_')
    expect(battPrefix(8)).toBe('BATT9_')
    expect(battPrefix(9)).toBe('BATTA_')
  })

  it('counts cells from the battery, then the setting, then the voltage', () => {
    expect(cellCount([3.9, 3.9, 3.9], 6, 25)).toEqual({ count: 3, source: 'reported' })
    expect(cellCount(null, 6, 16.8)).toEqual({ count: 6, source: 'set' })
    expect(cellCount(null, 0, 25.02)).toEqual({ count: 6, source: 'estimated' })
    // A full high-voltage pack is still six cells, not seven.
    expect(cellCount(null, undefined, 26.1)).toEqual({ count: 6, source: 'estimated' })
    expect(cellCount(null, undefined, 11.1)).toEqual({ count: 3, source: 'estimated' })
    expect(cellCount(null, undefined, null)).toBeNull()
  })

  it('spans the pack’s usable range, widened for what is drawn', () => {
    expect(voltageScale(6, [23.6, 24.9], [21, 20.4])).toEqual({ lo: 19.8, hi: 25.2 })
    // A full LiHV pack sits above 4.2 V a cell.
    expect(voltageScale(6, [26.1], [])).toEqual({ lo: 19.8, hi: 26.1 })
    expect(voltageScale(null, [11.4, 12.3], [])).toEqual({ lo: 11, hi: 13 })
    expect(voltageScale(null, [], [])).toBeNull()
  })

  it('tops the current axis at a round step', () => {
    expect(ampTop(4)).toBe(10)
    expect(ampTop(38.7)).toBe(50)
    expect(ampTop(120)).toBe(200)
  })

  it('draws a line that breaks over a gap and keeps a sag in a long window', () => {
    const lines = seriesLines([20, 22, null, 24, 24], 20, 24, 5, 'min')
    expect(lines).toEqual(['0.0,100.0 75.0,50.0', '225.0,0.0 300.0,0.0'])
    // Fifteen minutes in 300 points: three samples a point, the lowest kept.
    const volts = Array.from({ length: 900 }, (_, i) => (i === 451 ? 20 : 24))
    const [line] = seriesLines(volts, 20, 24, 900, 'min')
    expect(line!.split(' ')).toHaveLength(300)
    expect(line).toContain(',100.0')
  })

  it('places a threshold only inside the axis', () => {
    expect(markY(22.5, 19.8, 25.2)).toBeCloseTo(50)
    expect(markY(19, 19.8, 25.2)).toBeNull()
    expect(markY(undefined, 19.8, 25.2)).toBeNull()
  })

  it('measures resistance from sag, with the discharge taken out', () => {
    const R = 0.028
    const amps = Array.from({ length: 120 }, (_, t) => 14 + 10 * Math.sin(t / 5))
    // The resting voltage falls steadily while the load varies.
    const volts = amps.map((a, t) => 25 - t * 0.004 - a * R)
    expect(packResistance(volts, amps)).toBeCloseTo(R, 5)
  })

  it('declines to guess resistance from a steady load or too little', () => {
    expect(packResistance(Array(60).fill(24), Array(60).fill(14))).toBeNull()
    expect(packResistance([24, 23], [1, 30])).toBeNull()
  })

  it('works out efficiency per distance while moving, per minute while hovering', () => {
    // 340 W at 17 m/s (61.2 km/h): 5.6 Wh/km, 229 mAh/km.
    const cruise = efficiencyNow(steady(24, 14, 17), 0, KM)
    expect(cruise).toMatchObject({ kind: 'distance', unit: 'km' })
    expect(efficiencyText(cruise!)).toBe('5.5 Wh/km · 229 mAh/km')
    expect(efficiencyText(efficiencyNow(steady(24, 14, 17), 0, MI)!)).toBe('8.8 Wh/mi · 368 mAh/mi')
    const hover = efficiencyNow(steady(23, 21, 0.5), 0, KM)
    expect(efficiencyText(hover!)).toBe('483 W · 350 mAh/min')
    expect(efficiencyNow(steady(24, 14, 17, 5), 0, KM)).toBeNull()
  })

  it('averages a flight once it has lasted ten seconds', () => {
    const flight = {
      flying: false,
      seconds: 260,
      distanceM: 4000,
      packs: { 0: { wh: 25, mah: 1050 } },
    }
    expect(efficiencyText(efficiencyFlight(flight, 0, KM)!)).toBe('6.3 Wh/km · 263 mAh/km')
    expect(efficiencyFlight({ ...flight, seconds: 5 }, 0, KM)).toBeNull()
    expect(efficiencyFlight(null, 0, KM)).toBeNull()
  })

  it('prefers the vehicle’s time left, else the charge at the last minute’s current', () => {
    expect(timeLeftS(900, 6684, 14)).toBe(900)
    expect(timeLeftS(null, 7000, 14)).toBeCloseTo(1800)
    expect(timeLeftS(null, 7000, 0.2)).toBeNull()
    expect(timeLeftS(null, null, 14)).toBeNull()
    expect(averageAmps(steady(24, 14, 0), 0)).toBe(14)
  })

  it('turns charge into energy at a cell’s average voltage', () => {
    expect(energyLeftWh(1000, 6, 24)).toBeCloseTo(22.2)
    expect(energyLeftWh(1000, null, 24)).toBe(24)
  })

  it('writes durations', () => {
    expect(durationText(1710)).toBe('≈ 28 min')
    expect(durationText(3900)).toBe('≈ 1 h 05 min')
    expect(durationText(30)).toBe('< 1 min')
    expect(clockText(260)).toBe('4:20')
    expect(clockText(3860)).toBe('1:04:20')
  })

  it('puts both RPM sensors on one line, without thousands separators', () => {
    expect(rpmText([4820, 4790], [true, true])).toBe('4820, 4790')
    expect(rpmText([6120.4, null], [true, false])).toBe('6120')
    expect(rpmText([null, null], [true, undefined])).toBe('—')
    expect(rpmText([6120, null], [undefined, undefined])).toBe('6120')
    expect(rpmText([], [false, false])).toBeNull()
    expect(rpmText([], [undefined, undefined])).toBeNull()
  })

  it('colors the charge state the vehicle sets', () => {
    expect(chargeTone(1)).toBeUndefined()
    expect(chargeTone(2)).toBe('warn')
    expect(chargeTone(3)).toBe('bad')
  })
})
