import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import AppStatus from './AppStatus'
import GpsCard from './GpsCard'
import { useVehicleStore } from '../../stores/vehicle-store'
import { useConnectionStore } from '../../stores/connection-store'
import { useParamStore } from '../../stores/param-store'
import { SENSOR_BITS } from '../../protocol/sensors'
import type { GpsDetail } from '../../protocol/types'

const params = (values: Record<string, number>) =>
  act(() =>
    useParamStore
      .getState()
      .loaded(Object.entries(values).map(([name, value]) => ({ name, value, mavType: 9 }))),
  )

const report = (over: Partial<GpsDetail> = {}): GpsDetail => ({
  fix: 3,
  sats: 14,
  hdop: 0.7,
  vdop: 1.1,
  latDeg: -35.3632621,
  lonDeg: 149.1652374,
  altMslM: 584.1,
  hAccM: 0.9,
  vAccM: 1.6,
  velAccMs: 0.25,
  yawDeg: null,
  rtkSats: null,
  rtkAgeMs: null,
  ...over,
})

const vehicle = (patch: Record<string, unknown> = {}) =>
  act(() => {
    useConnectionStore.setState({ phase: 'connected', error: null })
    useVehicleStore.setState({
      present: true,
      systemStatus: 3,
      sensorsPresent: SENSOR_BITS.prearm | SENSOR_BITS.gps,
      sensorsHealth: SENSOR_BITS.prearm | SENSOR_BITS.gps,
      ...patch,
    })
  })

const row = (card: HTMLElement, label: string) =>
  within(card).getByText(label).parentElement!.querySelector('dd')!

beforeEach(() => {
  useVehicleStore.getState().reset()
  useParamStore.getState().reset()
})
afterEach(() => {
  cleanup()
  useConnectionStore.setState({ phase: 'idle', error: null, linkStats: null })
})

describe('the GPS card', () => {
  it('opens from the GPS reading on the app bar', () => {
    vehicle({ gpsFix: 3, gpsSats: 14, gpsReceivers: { 1: report() } })
    render(<AppStatus />)
    const gps = document.querySelector('button.app-status__item--gps') as HTMLButtonElement
    expect(gps.textContent).toContain('3D · 14')
    act(() => gps.click())
    const card = document.querySelector('.bar-pop .gps-card') as HTMLElement
    expect(row(card, 'Satellites').textContent).toBe('14')
    act(() => {
      fireEvent.pointerDown(document.body)
    })
    expect(document.querySelector('.gps-card')).toBeNull()
  })

  it('names the receiver from its boot lines, latched past the status ring', () => {
    vehicle({ gpsReceivers: { 1: report() } })
    const st = useVehicleStore.getState()
    act(() => {
      st.appendStatusText({ severity: 6, text: 'GPS 1: detected u-blox', at: 1 })
      st.appendStatusText({
        severity: 6,
        text: 'u-blox ZED-F9P 1 HW: 00190000 SW: EXT CORE 1.00 (0fa0ae)',
        at: 2,
      })
      for (let i = 0; i < 250; i++) st.appendStatusText({ severity: 6, text: `x${i}`, at: 3 + i })
    })
    render(<GpsCard />)
    const card = document.querySelector('.gps-card') as HTMLElement
    expect(row(card, 'Receiver').textContent).toBe('u-blox ZED-F9P')
    expect(row(card, 'Version').textContent).toBe('EXT CORE 1.00 (0fa0ae)')
    expect(row(card, 'HDOP / VDOP').textContent).toBe('0.70 / 1.10')
    expect(row(card, 'Accuracy H / V').textContent).toBe('0.90 / 1.60 m')
    expect(row(card, 'Position').textContent).toBe('-35.3632621, 149.1652374')
  })

  it('falls back on the setting when it connected after boot', () => {
    vehicle({ gpsReceivers: { 1: report() } })
    params({ GPS1_TYPE: 1, GPS1_RATE_MS: 200, GPS1_GNSS_MODE: 65 })
    render(<GpsCard />)
    const card = document.querySelector('.gps-card') as HTMLElement
    expect(row(card, 'Receiver').textContent).toBe('Auto')
    expect(row(card, 'Update rate').textContent).toBe('5 Hz')
    expect(row(card, 'Constellations').textContent).toBe('GPS, GLONASS')
    expect(screen.queryByText('GPS 2')).toBeNull()
  })

  it('says why there is nothing when GPS1_TYPE is None', () => {
    vehicle({ sensorsPresent: SENSOR_BITS.prearm })
    params({ GPS1_TYPE: 0, GPS2_TYPE: 0 })
    render(<GpsCard />)
    const card = document.querySelector('.gps-card') as HTMLElement
    expect(card.querySelector('.la-hint')?.textContent).toBe(
      'GPS1_TYPE is None, so the vehicle sends no GPS data',
    )
    expect(row(card, 'Receiver').textContent).toBe('Off')
    expect(within(card).queryByText('Fix')).toBeNull()
  })

  it('reads the names older firmware uses', () => {
    vehicle({ sensorsPresent: SENSOR_BITS.prearm })
    params({ GPS_TYPE: 0 })
    render(<GpsCard />)
    expect(document.querySelector('.gps-card .la-hint')?.textContent).toContain('GPS_TYPE is None')
  })

  it('draws the second receiver and what the vehicle navigates on', () => {
    vehicle({
      gpsReceivers: {
        1: report(),
        2: report({ fix: 6, rtkSats: 12, rtkAgeMs: 400, yawDeg: 87.5 }),
      },
    })
    params({ GPS1_TYPE: 9, GPS2_TYPE: 9, GPS1_CAN_NODEID: 125, GPS_AUTO_SWITCH: 2 })
    render(<GpsCard />)
    const second = screen.getByRole('region', { name: 'GPS 2' })
    expect(row(second, 'Fix').textContent).toBe('RTK fixed')
    expect(row(second, 'RTK').textContent).toBe('12 sats · 0.4 s old')
    expect(row(second, 'GPS heading').textContent).toBe('87.5°')
    const first = screen.getByRole('region', { name: 'GPS 1' })
    expect(row(first, 'Receiver').textContent).toBe('DroneCAN node 125')
    expect(screen.getByText('Blended')).toBeTruthy()
  })

  it('reports a receiver that was set but not found', () => {
    vehicle({ sensorsHealth: SENSOR_BITS.prearm })
    params({ GPS1_TYPE: 2 })
    act(() =>
      useVehicleStore
        .getState()
        .appendStatusText({ severity: 6, text: 'GPS 1: was not found', at: 1 }),
    )
    render(<GpsCard />)
    const card = document.querySelector('.gps-card') as HTMLElement
    expect(row(card, 'Receiver').textContent).toBe('Not found')
    expect(card.querySelector('.la-hint')?.textContent).toBe(
      'The vehicle reports its GPS unhealthy',
    )
  })
})
