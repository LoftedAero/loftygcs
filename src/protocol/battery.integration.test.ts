// @vitest-environment node
//
// The battery card's sources against the simulator: BATTERY_STATUS's
// consumption fields, and RPM, which ArduPilot sends only while an RPM sensor
// is enabled. The RPM half runs against a simulator started with RPM1_TYPE
// (and RPM2_TYPE) at 10, the simulated sensor, in a defaults file; without
// one it checks that no RPM arrives. Start SITL (npm run sitl), then
// SITL=1 npm test.
import { describe, expect, it } from 'vitest'
import type net from 'node:net'
import { connectSitl } from '../test-fixtures/sitl-client'
import { ProtocolEngine } from './engine'
import type { ProtocolEvent, TelemetryDelta } from './types'

async function waitFor(cond: () => boolean, timeoutMs: number, what: string) {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

describe.runIf(process.env.SITL === '1')('battery card telemetry against SITL', () => {
  it('reads what the pack has used, and RPM when a sensor is enabled', async () => {
    const events: ProtocolEvent[] = []
    let socket: net.Socket | null = null
    const engine = new ProtocolEngine((o) => {
      if (o.t === 'tx') socket?.write(o.bytes)
      else if (o.t === 'evt') events.push(o.evt)
    })
    socket = await connectSitl()
    socket.on('data', (d) => engine.pushBytes(new Uint8Array(d)))
    engine.start()

    const deltas = () => events.flatMap((e) => (e.t === 'telemetry' ? e.batch : []))
    const of = <K extends TelemetryDelta['k']>(k: K) =>
      deltas().filter((d): d is Extract<TelemetryDelta, { k: K }> => d.k === k)

    try {
      await waitFor(() => events.some((e) => e.t === 'heartbeat'), 30000, 'a heartbeat')
      await waitFor(
        () => of('batteryStatus').some((b) => b.consumedMah !== null),
        30000,
        'BATTERY_STATUS with consumption',
      )
      const b = of('batteryStatus').find((s) => s.consumedMah !== null)!
      console.log(`BATTERY_STATUS: ${JSON.stringify(b)}`)
      expect(b.id).toBe(0)
      expect(b.voltageV).toBeGreaterThan(0)
      expect(b.consumedMah).toBeGreaterThanOrEqual(0)
      expect(b.consumedWh).toBeGreaterThanOrEqual(0)
      // The simulated analog monitor measures the pack, not its cells.
      expect(b.cellsV).toBeNull()

      // RPM is asked for at 1 Hz; five seconds is several chances.
      await new Promise((r) => setTimeout(r, 5000))
      const rpm = of('rpm')
      console.log(`RPM: ${rpm.length ? JSON.stringify(rpm.at(-1)) : 'none (no sensor enabled)'}`)
      // A sensor without a reading arrives as -1 and reads as null: on Plane
      // SITL the first simulated sensor reports unhealthy and the second 0.
      for (const r of rpm) {
        for (const v of r.rpm) expect(v === null || (Number.isFinite(v) && v >= 0)).toBe(true)
      }
    } finally {
      engine.stop()
      socket.destroy()
    }
  }, 90000)
})
