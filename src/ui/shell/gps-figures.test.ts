import { describe, expect, it } from 'vitest'
import {
  constellationsText,
  receiverFigure,
  versionText,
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

  it('never calls a reporting receiver off, and names one that announced itself', () => {
    expect(receiverFigure(1, 0, undefined, undefined, 'GPS1_TYPE').value).toBe('Off')
    expect(receiverFigure(1, 0, undefined, undefined, 'GPS1_TYPE', true).value).toBe('—')
    const id = { driver: 'u-blox', notFound: false, module: 'SAM-M10Q', hw: '000A0000', sw: 'X' }
    expect(receiverFigure(1, 0, id, undefined, 'GPS1_TYPE').value).toBe('u-blox SAM-M10Q')
  })

  it('drops the end of a version split across STATUSTEXT pieces', () => {
    const id = { driver: null, notFound: false, module: 'SAM-M10Q', hw: '000A0000', sw: '' }
    expect(versionText({ ...id, sw: 'ROM SPG 5.10 (7' })).toBe('ROM SPG 5.10')
    expect(versionText({ ...id, sw: 'ROM SPG 5.10 (7b202e)' })).toBe('ROM SPG 5.10 (7b202e)')
    expect(versionText({ ...id, sw: '' })).toBeNull()
  })
})
