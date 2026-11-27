import { describe, expect, it } from 'vitest'
import {
  constellationsText,
  dopText,
  gpsParamName,
  gpsTypeText,
  switchingText,
  updateRateText,
} from './gps-figures'

const entries = (names: string[]) => new Map(names.map((n) => [n, { value: 1 }]))

describe('gps figures', () => {
  it('finds a setting under the current or the older name', () => {
    expect(gpsParamName(entries(['GPS1_TYPE']), 1, 'TYPE')).toBe('GPS1_TYPE')
    expect(gpsParamName(entries(['GPS_TYPE2']), 2, 'TYPE')).toBe('GPS_TYPE2')
    expect(gpsParamName(entries(['GPS_CAN_NODEID1']), 1, 'CAN_NODEID')).toBe('GPS_CAN_NODEID1')
    expect(gpsParamName(entries([]), 2, 'RATE_MS')).toBe('GPS2_RATE_MS')
  })

  it('names types from its table, then the metadata', () => {
    expect(gpsTypeText(2)).toBe('u-blox')
    expect(gpsTypeText(99, { values: { 99: 'Future' } })).toBe('Future')
    expect(gpsTypeText(98)).toBe('Type 98')
  })

  it('decodes the constellation mask', () => {
    expect(constellationsText(0)).toBe('As the receiver is set')
    expect(constellationsText(1 | 4 | 8)).toBe('GPS, Galileo, BeiDou')
    expect(constellationsText(undefined)).toBeNull()
  })

  it('writes rates, dilutions and switching', () => {
    expect(updateRateText(200)).toBe('5 Hz')
    expect(updateRateText(300)).toBe('3.3 Hz')
    expect(updateRateText(0)).toBeNull()
    expect(dopText(null, null)).toBe('—')
    expect(dopText(1.234, null)).toBe('1.23 / —')
    expect(switchingText(0, 1)).toBe('GPS 2')
    expect(switchingText(4, 0)).toBe('GPS 1 while it has a 3D fix')
    expect(switchingText(7, 0)).toBeNull()
  })
})
