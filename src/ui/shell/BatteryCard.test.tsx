import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import AppStatus from './AppStatus'
import BatteryCard from './BatteryCard'
import { useVehicleStore, type BatteryReading } from '../../stores/vehicle-store'
import { useConnectionStore } from '../../stores/connection-store'
import { useParamStore } from '../../stores/param-store'
import {
  clearBatteryHistory,
  recordBatterySample,
  type PackSample,
} from '../../stores/battery-history-store'
import { SENSOR_BITS } from '../../protocol/sensors'

const params = (values: Record<string, number>) =>
  act(() =>
    useParamStore
      .getState()
      .loaded(Object.entries(values).map(([name, value]) => ({ name, value, mavType: 9 }))),
  )

const reading = (over: Partial<BatteryReading> = {}): BatteryReading => ({
  voltageV: 23.62,
  currentA: 14.2,
  remainingPct: 84,
  chargeState: 1,
  cellsV: null,
  consumedMah: 1316,
  consumedWh: 30.4,
  temperatureC: null,
  timeRemainingS: null,
  ...over,
})

const vehicle = (patch: Record<string, unknown> = {}) =>
  act(() => {
    useConnectionStore.setState({ phase: 'connected', error: null })
    useVehicleStore.setState({
      present: true,
      systemStatus: 3,
      batteryV: 23.62,
      batteryA: 14.2,
      batteryPct: 84,
      throttlePct: 46,
      sensorsPresent: SENSOR_BITS.prearm | SENSOR_BITS.battery,
      sensorsHealth: SENSOR_BITS.prearm | SENSOR_BITS.battery,
      ...patch,
    })
  })

/** A minute of samples, the first at full charge so the cells can be estimated. */
const minute = (packs: (t: number) => Record<number, PackSample>, gs = 17) =>
  act(() => {
    for (let t = 0; t < 60; t++) {
      recordBatterySample(
        { packs: packs(t), throttlePct: 46, groundspeedMs: gs, flying: t > 0 },
        1000 * t,
      )
    }
  })

const row = (card: HTMLElement, label: string) =>
  within(card).getByText(label).parentElement!.querySelector('dd')!

beforeEach(() => {
  useVehicleStore.getState().reset()
  useParamStore.getState().reset()
  clearBatteryHistory()
})
afterEach(() => {
  cleanup()
  useConnectionStore.setState({ phase: 'idle', error: null, linkStats: null })
})

describe('the battery card', () => {
  it('opens from the battery reading on the app bar', () => {
    vehicle({ batteries: { 0: reading() } })
    minute((t) => ({ 0: { v: t === 0 ? 25.02 : 23.62, a: 14.2 } }))
    render(<AppStatus />)
    const batt = document.querySelector('button.app-status__item--battery') as HTMLButtonElement
    expect(batt.textContent).toContain('84%')
    act(() => batt.click())
    const card = document.querySelector('.bar-pop .batt-card') as HTMLElement
    expect(card.querySelector('.batt-card__remaining')!.textContent).toBe('Remaining84%')
    act(() => {
      fireEvent.pointerDown(document.body)
    })
    expect(document.querySelector('.batt-card')).toBeNull()
  })

  it('shows the pack now, what is left and how efficiently it is used', () => {
    vehicle({ batteries: { 0: reading() }, rpm: [6120, null] })
    params({
      BATT_CAPACITY: 8000,
      BATT_LOW_VOLT: 21,
      BATT_CRT_VOLT: 20.4,
      RPM1_TYPE: 2,
      RPM2_TYPE: 0,
    })
    minute((t) => ({ 0: { v: t === 0 ? 25.02 : 23.62, a: 14.2 } }))
    render(<BatteryCard />)
    const card = document.querySelector('.batt-card') as HTMLElement
    expect(row(card, 'Throttle').textContent).toBe('46%')
    expect(row(card, 'Cells').textContent).toBe('6S · estimated')
    expect(row(card, 'Per cell').textContent).toBe('3.94 V')
    expect(row(card, 'Consumed').textContent).toBe('1,316 mAh · 30.4 Wh')
    expect(row(card, 'Left').textContent).toBe('6,684 of 8,000 mAh')
    expect(row(card, 'Time left').textContent).toBe('≈ 28 min')
    expect(row(card, 'RPM').textContent).toBe('6120')
    expect(row(card, 'Now').textContent).toMatch(/Wh\/km · \d+ mAh\/km$/)
    expect(row(card, 'Range left').textContent).toMatch(/^≈ \d+ km$/)
    expect(row(card, 'Highest voltage').textContent).toBe('25.02 V')
    expect(row(card, 'Highest current').textContent).toBe('14.2 A')
    // The thresholds are drawn on the axis and named under it.
    expect(card.querySelector('.batt-card__mark--low')).not.toBeNull()
    expect(card.querySelector('.batt-card__mark-key--crit')!.textContent).toBe('Critical 20.4 V')
  })

  it('shows each cell a smart battery reports, and switches between packs', () => {
    const cells = [3.86, 3.85, 3.87, 3.84, 3.86, 3.85]
    vehicle({
      batteries: {
        0: reading({ voltageV: 23.13, cellsV: cells, remainingPct: 61, temperatureC: 38 }),
        1: reading({ voltageV: 23.3, remainingPct: 63, consumedMah: 1500 }),
      },
    })
    minute(() => ({ 0: { v: 23.13, a: 21 }, 1: { v: 23.3, a: 20 } }), 0)
    render(<BatteryCard />)
    const card = document.querySelector('.batt-card') as HTMLElement
    const packs = within(card).getAllByRole('button', { name: /Battery/ })
    expect(packs.map((b) => b.textContent)).toEqual(['Battery 1 · 61%', 'Battery 2 · 63%'])
    expect(row(card, 'Cells').textContent).toBe('6S · reported')
    expect(card.querySelectorAll('.batt-card__cell')).toHaveLength(6)
    expect(row(card, 'Lowest cell').textContent).toBe('3.84 V · spread 0.03 V')
    expect(row(card, 'Temperature').textContent).toBe('38 °C')
    // Hovering: per minute, not per distance.
    expect(row(card, 'Now').textContent).toMatch(/ W · \d+ mAh\/min$/)
    act(() => packs[1]!.click())
    expect(row(card, 'Consumed').textContent).toBe('1,500 mAh · 30.4 Wh')
    expect(card.querySelectorAll('.batt-card__cell')).toHaveLength(0)
  })

  it('says when the vehicle has no battery monitor', () => {
    vehicle({ sensorsPresent: SENSOR_BITS.prearm, batteryV: 0 })
    render(<BatteryCard />)
    expect(document.querySelector('.batt-card')!.textContent).toBe('No battery monitor')
  })
})
