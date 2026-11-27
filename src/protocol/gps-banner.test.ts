import { describe, expect, it } from 'vitest'
import {
  driverText,
  parseGpsBanner,
  receiverText,
  ubloxGeneration,
  withGpsBanner,
} from './gps-banner'

describe('parseGpsBanner', () => {
  it('reads the detection line, old and new', () => {
    expect(parseGpsBanner('GPS 1: detected u-blox')).toEqual({
      kind: 'detected',
      instance: 1,
      driver: 'u-blox',
    })
    expect(parseGpsBanner('GPS 2: detected as u-blox at 230400 baud')).toEqual({
      kind: 'detected',
      instance: 2,
      driver: 'u-blox',
    })
    expect(parseGpsBanner('GPS 1: probing for u-blox at 230400 baud')).toMatchObject({
      kind: 'detected',
      driver: 'u-blox',
    })
    expect(parseGpsBanner('GPS 2: specified as NMEA')).toMatchObject({
      instance: 2,
      driver: 'NMEA',
    })
    expect(parseGpsBanner('GPS 1: detected DroneCAN1-125')).toMatchObject({
      driver: 'DroneCAN1-125',
    })
  })

  it('reads a u-blox version line with and without the module', () => {
    expect(parseGpsBanner('u-blox ZED-F9P 1 HW: 00190000 SW: EXT CORE 1.00 (0fa0ae)')).toEqual({
      kind: 'ublox',
      instance: 1,
      module: 'ZED-F9P',
      hw: '00190000',
      sw: 'EXT CORE 1.00 (0fa0ae)',
    })
    expect(parseGpsBanner('u-blox 2 HW: 00080000 SW: ROM CORE 3.01 (107888)')).toEqual({
      kind: 'ublox',
      instance: 2,
      module: null,
      hw: '00080000',
      sw: 'ROM CORE 3.01 (107888)',
    })
  })

  it('reads the prearm not-found line and ignores the rest', () => {
    expect(parseGpsBanner('GPS 1: was not found')).toEqual({ kind: 'notFound', instance: 1 })
    expect(parseGpsBanner('PreArm: GPS 1: Bad fix')).toBeNull()
    expect(parseGpsBanner('u-blox 1 saving config')).toBeNull()
  })
})

describe('withGpsBanner', () => {
  it('latches per receiver, and a detection clears not found', () => {
    let ids = withGpsBanner({}, 'GPS 1: was not found')
    expect(ids[1]?.notFound).toBe(true)
    ids = withGpsBanner(ids, 'GPS 1: detected u-blox')
    ids = withGpsBanner(ids, 'u-blox 1 HW: 000A0000 SW: ROM SPG 5.10 (7b202e)')
    expect(ids[1]).toEqual({
      driver: 'u-blox',
      notFound: false,
      module: null,
      hw: '000A0000',
      sw: 'ROM SPG 5.10 (7b202e)',
    })
    expect(ids[2]).toBeUndefined()
  })

  it('returns the same object for an unrelated line', () => {
    const ids = {}
    expect(withGpsBanner(ids, 'ArduPlane V4.7.1')).toBe(ids)
  })
})

describe('naming a receiver', () => {
  it('names DroneCAN by node and bus', () => {
    expect(driverText('DroneCAN2-17')).toBe('DroneCAN node 17 (bus 2)')
    expect(driverText('NMEA')).toBe('NMEA')
  })

  it('tells F9 from M9 by the software line, as ArduPilot does', () => {
    expect(ubloxGeneration('00190000', 'EXT CORE 1.00 (0fa0ae)')).toBe('F9')
    expect(ubloxGeneration('00190000', 'EXT CORE 4.04 (7f89f7)')).toBe('M9')
    expect(ubloxGeneration('12345678', 'X')).toBeNull()
  })

  it('prefers the module, then the generation, then the driver', () => {
    const base = { driver: 'u-blox', notFound: false, module: null, hw: null, sw: null }
    expect(receiverText(base)).toBe('u-blox')
    expect(receiverText({ ...base, hw: '00080000', sw: 'ROM CORE 3.01' })).toBe('u-blox M8')
    expect(receiverText({ ...base, module: 'NEO-F9P', hw: '00190000', sw: 'EXT CORE 1' })).toBe(
      'u-blox NEO-F9P',
    )
    expect(receiverText({ ...base, driver: null })).toBeNull()
  })
})
