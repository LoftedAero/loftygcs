import { describe, expect, it } from 'vitest'
import { mergeServoOutputs, messageToDeltas, packVoltage } from './telemetry'
import type { DecodedMessage } from './types'

function servoRaw(port: number, values: number[]): DecodedMessage {
  const fields: Record<string, number> = { timeUsec: 0, port }
  values.forEach((v, i) => {
    fields[`servo${i + 1}Raw`] = v
  })
  return { msgid: 36, msgName: 'SERVO_OUTPUT_RAW', sysid: 1, compid: 1, seq: 0, fields }
}

describe('SERVO_OUTPUT_RAW', () => {
  it('reads sixteen outputs in order, SERVO1 first', () => {
    const values = Array.from({ length: 16 }, (_, i) => 1000 + i)
    expect(messageToDeltas(servoRaw(0, values))).toEqual([
      { k: 'servoOutputs', port: 0, valuesUs: values },
    ])
  })

  it('reads the extension fields a MAVLink 1 sender leaves out as zero', () => {
    // servo9Raw..servo16Raw are extensions; an older sender stops at eight.
    const [delta] = messageToDeltas(servoRaw(0, [1100, 1200, 1300, 1400, 0, 0, 0, 0]))
    expect(delta).toMatchObject({ k: 'servoOutputs', port: 0 })
    expect((delta as { valuesUs: number[] }).valuesUs).toHaveLength(16)
    expect((delta as { valuesUs: number[] }).valuesUs.slice(8)).toEqual(Array(8).fill(0))
  })

  it('ignores a port ArduPilot never sends', () => {
    expect(messageToDeltas(servoRaw(2, [1500]))).toEqual([])
  })
})

describe('mergeServoOutputs', () => {
  // SITL builds with 16 channels and sends only port 0. A board with more
  // than 1 MB of flash builds with 32 and sends port 1 right after it every
  // cycle, usually all zeros.
  it('keeps outputs 1-16 when the port-1 message follows', () => {
    const low = Array.from({ length: 16 }, () => 1000)
    const high = Array(16).fill(0)
    const merged = mergeServoOutputs(mergeServoOutputs([], 0, low), 1, high)
    expect(merged.slice(0, 16)).toEqual(low)
    expect(merged.slice(16)).toEqual(high)
  })

  it('places port 1 at SERVO17', () => {
    const merged = mergeServoOutputs([], 1, [1234])
    expect(merged).toHaveLength(32)
    expect(merged[16]).toBe(1234)
    expect(merged[0]).toBe(0)
  })

  it('does not mutate what it was given', () => {
    const prev = [1500]
    mergeServoOutputs(prev, 0, [1600])
    expect(prev).toEqual([1500])
  })
})

describe('BATTERY_STATUS', () => {
  const U = 0xffff
  const status = (fields: DecodedMessage['fields']): DecodedMessage => ({
    msgid: 147,
    msgName: 'BATTERY_STATUS',
    sysid: 1,
    compid: 1,
    seq: 0,
    fields,
  })

  it('reads a second monitor by its instance, with the wire’s -1s kept', () => {
    const voltages = [12600, U, U, U, U, U, U, U, U, U]
    expect(
      messageToDeltas(
        status({
          id: 1,
          voltages,
          voltagesExt: [0, 0, 0, 0],
          currentBattery: -1,
          batteryRemaining: -1,
          chargeState: 2,
        }),
      ),
    ).toEqual([
      {
        k: 'batteryStatus',
        id: 1,
        voltageV: 12.6,
        currentA: -1,
        remainingPct: -1,
        chargeState: 2,
      },
    ])
  })

  it('reads a charge state the vehicle left out as undefined', () => {
    const [d] = messageToDeltas(
      status({ id: 0, voltages: [U, U, U, U, U, U, U, U, U, U], currentBattery: 0 }),
    )
    expect(d).toMatchObject({ chargeState: 0 })
  })

  it('adds up a total ArduPilot carried past what one slot holds', () => {
    // 100.4 V: a full first slot and the rest in the next, as
    // `send_battery_status` writes a big pack with no cell readings.
    expect(packVoltage([65534, 34866, U, U, U, U, U, U, U, U], [0, 0, 0, 0])).toBe(100.4)
  })

  it('sums measured cells, the extension included', () => {
    const cells = Array(10).fill(4200)
    expect(packVoltage(cells, [4200, 4200, 0, 0])).toBeCloseTo(50.4)
  })

  it('says nothing was measured rather than zero volts', () => {
    expect(packVoltage(Array(10).fill(U), [0, 0, 0, 0])).toBeNull()
  })
})

describe('the voice callouts’ messages', () => {
  const msg = (msgName: string, fields: Record<string, number>) => ({
    msgid: 0,
    msgName,
    sysid: 1,
    compid: 1,
    seq: 0,
    fields,
  })

  it('reads home in degrees and meters', () => {
    expect(
      messageToDeltas(
        msg('HOME_POSITION', { latitude: -353632621, longitude: 1491652374, altitude: 584090 }),
      ),
    ).toEqual([{ k: 'home', latDeg: -35.3632621, lonDeg: 149.1652374, altMslM: 584.09 }])
  })

  it('reads the landed state', () => {
    expect(messageToDeltas(msg('EXTENDED_SYS_STATE', { landedState: 2, vtolState: 0 }))).toEqual([
      { k: 'flightState', landed: 2, vtol: 0 },
    ])
  })

  it('reads a fence breach and which fence', () => {
    expect(
      messageToDeltas(msg('FENCE_STATUS', { breachStatus: 1, breachType: 2, breachCount: 1 })),
    ).toEqual([{ k: 'fence', breached: true, breachType: 2 }])
  })
})

describe('GPS_RAW_INT and GPS2_RAW', () => {
  const gps = (msgName: string, fields: Record<string, number>): DecodedMessage => ({
    msgid: msgName === 'GPS2_RAW' ? 124 : 24,
    msgName,
    sysid: 1,
    compid: 1,
    seq: 0,
    fields: {
      fixType: 3,
      satellitesVisible: 12,
      lat: -353632621,
      lon: 1491652374,
      alt: 584000,
      ...fields,
    },
  })

  it('reads the precision ArduPilot reports', () => {
    const [d] = messageToDeltas(
      gps('GPS_RAW_INT', { eph: 70, epv: 110, hAcc: 900, vAcc: 1600, velAcc: 250, yaw: 0 }),
    )
    expect(d).toMatchObject({
      k: 'gps',
      hdop: 0.7,
      detail: { hdop: 0.7, vdop: 1.1, hAccM: 0.9, vAccM: 1.6, velAccMs: 0.25, yawDeg: null },
    })
    expect((d as { detail: { altMslM: number } }).detail.altMslM).toBe(584)
  })

  it('takes 65535 and zero as "not reported"', () => {
    const [d] = messageToDeltas(
      gps('GPS_RAW_INT', { eph: 65535, epv: 65535, hAcc: 0, vAcc: 0, velAcc: 0, yaw: 65535 }),
    )
    expect(d).toMatchObject({
      detail: { hdop: null, vdop: null, hAccM: null, vAccM: null, velAccMs: null, yawDeg: null },
    })
  })

  it('reads a second receiver with RTK and a heading, north as 36000', () => {
    const [d] = messageToDeltas(
      gps('GPS2_RAW', { fixType: 6, eph: 50, epv: 80, dgpsNumch: 11, dgpsAge: 600, yaw: 36000 }),
    )
    expect(d).toMatchObject({
      k: 'gps2',
      fixType: 6,
      detail: { rtkSats: 11, rtkAgeMs: 600, yawDeg: 0 },
    })
  })
})
