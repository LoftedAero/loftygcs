// @vitest-environment node
//
// The GPS card's sources against a freshly booted simulator: the receiver's
// boot line, and the precision fields in GPS_RAW_INT. Start SITL (npm run
// sitl), then SITL=1 npm test.
import { describe, expect, it } from 'vitest'
import type net from 'node:net'
import { connectSitl } from '../test-fixtures/sitl-client'
import { ProtocolEngine } from './engine'
import { parseGpsBanner } from './gps-banner'
import type { GpsDetail, ProtocolEvent } from './types'

async function waitFor(cond: () => boolean, timeoutMs: number, what: string) {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

describe.runIf(process.env.SITL === '1')('GPS details against SITL', () => {
  it('names the receiver at boot and reports its precision', async () => {
    const events: ProtocolEvent[] = []
    let socket: net.Socket | null = null
    const engine = new ProtocolEngine((o) => {
      if (o.t === 'tx') socket?.write(o.bytes)
      else if (o.t === 'evt') events.push(o.evt)
    })
    socket = await connectSitl()
    socket.on('data', (d) => engine.pushBytes(new Uint8Array(d)))
    engine.start()

    const texts = () => events.flatMap((e) => (e.t === 'statustext' ? [e.text] : []))
    const lines = () => texts().map(parseGpsBanner).filter(Boolean)
    const fixes = () =>
      events
        .flatMap((e) => (e.t === 'telemetry' ? e.batch : []))
        .flatMap((d) => (d.k === 'gps' ? [d.detail] : []))
    const located = (): GpsDetail | undefined => fixes().find((d) => d.fix >= 3)

    try {
      await waitFor(() => events.some((e) => e.t === 'heartbeat'), 30000, 'a heartbeat')
      await waitFor(() => lines().some((l) => l!.kind === 'detected'), 30000, 'GPS 1: detected')
      await waitFor(() => located() !== undefined, 60000, 'a 3D fix')
      const d = located()!
      console.log(`GPS lines: ${JSON.stringify(lines())}`)
      console.log(`GPS_RAW_INT: ${JSON.stringify(d)}`)
      expect(lines().find((l) => l!.kind === 'detected')).toMatchObject({ instance: 1 })
      expect(d.sats).toBeGreaterThan(0)
      expect(d.hdop).not.toBeNull()
      expect(Math.abs(d.latDeg)).toBeGreaterThan(0)
    } finally {
      engine.stop()
      socket.destroy()
    }
  }, 120000)
})
