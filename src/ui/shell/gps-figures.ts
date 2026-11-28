import { receiverText, type GpsIdentity } from '../../protocol/gps-banner'
import type { ParamMeta } from '../../services/param-metadata'

// The GPS card's wording, kept apart from the component so it can be tested
// without rendering.

type Values = ReadonlyMap<string, { value: number }>

/**
 * A receiver's setting under 4.6's names (GPS1_TYPE) or the older ones
 * (GPS_TYPE, GPS_TYPE2); a firmware has one set or the other.
 */
const NAMES: Record<string, (n: number) => string[]> = {
  TYPE: (n) => [`GPS${n}_TYPE`, n === 1 ? 'GPS_TYPE' : 'GPS_TYPE2'],
  RATE_MS: (n) => [`GPS${n}_RATE_MS`, n === 1 ? 'GPS_RATE_MS' : 'GPS_RATE_MS2'],
  GNSS_MODE: (n) => [`GPS${n}_GNSS_MODE`, n === 1 ? 'GPS_GNSS_MODE' : 'GPS_GNSS_MODE2'],
  CAN_NODEID: (n) => [`GPS${n}_CAN_NODEID`, `GPS_CAN_NODEID${n}`],
}

export type GpsSetting = 'TYPE' | 'RATE_MS' | 'GNSS_MODE' | 'CAN_NODEID'

/** The parameter's name on this vehicle, or the current name when neither is downloaded. */
export function gpsParamName(entries: Values, n: number, field: GpsSetting): string {
  const names = NAMES[field]!(n)
  return names.find((name) => entries.has(name)) ?? names[0]!
}

export function gpsParam(entries: Values, n: number, field: GpsSetting): number | undefined {
  return entries.get(gpsParamName(entries, n, field))?.value
}

// GPS_TYPE's values in 4.7, for when the metadata has not loaded.
const TYPES: Record<number, string> = {
  0: 'None',
  1: 'Auto',
  2: 'u-blox',
  5: 'NMEA',
  6: 'SiRF',
  7: 'HIL',
  8: 'SwiftNav',
  9: 'DroneCAN',
  10: 'Septentrio',
  11: 'Trimble',
  13: 'ERB',
  14: 'MAVLink',
  15: 'NOVA',
  16: 'Hemisphere NMEA',
  17: 'u-blox moving baseline base',
  18: 'u-blox moving baseline rover',
  19: 'MSP',
  20: 'AllyStar',
  21: 'External AHRS',
  22: 'DroneCAN moving baseline base',
  23: 'DroneCAN moving baseline rover',
  24: 'Unicore NMEA',
  25: 'Unicore moving baseline',
  26: 'Septentrio dual antenna',
}

export function gpsTypeText(type: number, meta?: ParamMeta): string {
  return TYPES[type] ?? meta?.values?.[type] ?? `Type ${type}`
}

export type Tone = 'warn' | 'bad'

export interface Figure {
  value: string
  tone?: Tone
  title?: string
}

/**
 * Which receiver it is: what it said at boot, else what GPSn_TYPE expects.
 * A receiver names itself only when the flight controller starts, so a GCS
 * that connected later sees the setting.
 */
export function receiverFigure(
  n: number,
  type: number | undefined,
  id: GpsIdentity | undefined,
  nodeId: number | undefined,
  typeParam: string,
  reporting = false,
): Figure {
  const named = id ? receiverText(id) : null
  if (named) return { value: named, title: `GPS ${n} as it announced itself at boot` }
  // A receiver that is reporting is not off, whatever a downloaded setting says: ArduPilot
  // sends nothing for a receiver at None, and a parameter set from before a change and a
  // reboot can still hold 0.
  if (type === 0 && !reporting) {
    return { value: 'Off', tone: 'warn', title: `${typeParam} is None` }
  }
  if (id?.notFound) {
    return { value: 'Not found', tone: 'bad', title: `GPS ${n} is set but did not answer` }
  }
  const set = type === undefined || type === 0 ? null : gpsTypeText(type)
  if (nodeId && nodeId > 0) {
    return { value: `DroneCAN node ${nodeId}`, title: `Set by ${typeParam}: ${set ?? 'unknown'}` }
  }
  return {
    value: set ?? '—',
    title: `Set by ${typeParam}; the receiver names itself only when the flight controller starts`,
  }
}

/**
 * The version a u-blox receiver reported, or null. ArduPilot sends a line over 50 characters as
 * pieces, and the status feed takes each piece as its own line, so a line naming its module can
 * end mid-hash; an unclosed parenthesis is dropped.
 */
export function versionText(id: GpsIdentity | undefined): string | null {
  if (!id?.sw) return null
  const open = id.sw.lastIndexOf('(')
  return open > 0 && !id.sw.includes(')', open) ? id.sw.slice(0, open).trimEnd() : id.sw
}

const CONSTELLATIONS = ['GPS', 'SBAS', 'Galileo', 'BeiDou', 'IMES', 'QZSS', 'GLONASS', 'NavIC']

/** GPSn_GNSS_MODE: 0 leaves the receiver as it is configured. */
export function constellationsText(mask: number | undefined): string | null {
  if (mask === undefined) return null
  if (mask === 0) return 'As the receiver is set'
  const on = CONSTELLATIONS.filter((_, bit) => (mask & (1 << bit)) !== 0)
  return on.length > 0 ? on.join(', ') : 'As the receiver is set'
}

/** GPSn_RATE_MS as a rate. */
export function updateRateText(ms: number | undefined): string | null {
  if (ms === undefined || ms <= 0) return null
  const hz = 1000 / ms
  return `${Number.isInteger(hz) ? hz : hz.toFixed(1)} Hz`
}

/** HDOP and VDOP together. */
export function dopText(hdop: number | null, vdop: number | null): string {
  const f = (v: number | null) => (v === null ? '—' : v.toFixed(2))
  return hdop === null && vdop === null ? '—' : `${f(hdop)} / ${f(vdop)}`
}

/** Below 2 HDOP is good, above 5 is poor; nothing between is worth a color. */
export function dopTone(hdop: number | null): Tone | undefined {
  return hdop !== null && hdop > 5 ? 'warn' : undefined
}

/**
 * GPS_AUTO_SWITCH and GPS_PRIMARY: which receiver the vehicle navigates on
 * when it has two.
 */
export function switchingText(autoSwitch: number | undefined, primary: number | undefined) {
  const first = primary === 1 ? 'GPS 2' : 'GPS 1'
  switch (autoSwitch) {
    case 0:
      return first
    case 1:
      return 'The better of the two'
    case 2:
      return 'Blended'
    case 4:
      return `${first} while it has a 3D fix`
    default:
      return null
  }
}

/** Whether to draw GPS 2: set up, or heard from. */
export function hasSecond(
  type2: number | undefined,
  reported: boolean,
  id: GpsIdentity | undefined,
): boolean {
  return (type2 !== undefined && type2 !== 0) || reported || id !== undefined
}
