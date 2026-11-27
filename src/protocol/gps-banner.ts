// What a GPS receiver is, from the lines ArduPilot sends about it.
//
// MAVLink has no message naming the receiver, and no parameter records it
// (GPSn_TYPE stays Auto). ArduPilot says it only at boot, in STATUSTEXTs
// when the driver attaches and at its first fix, and a u-blox receiver adds
// its module and versions from MON-VER ("u-blox ZED-F9P 1 HW: 00190000 SW:
// EXT CORE 1.00 (...)"). The same lines open every dataflash log. A GCS that
// connects after boot has missed them, so callers latch what they see and
// fall back on GPSn_TYPE.
//
// Pure: no DOM, React or Node.

export type GpsBannerLine =
  | { kind: 'detected'; instance: number; driver: string }
  | { kind: 'notFound'; instance: number }
  | { kind: 'ublox'; instance: number; module: string | null; hw: string; sw: string }

// Sent when the driver attaches ("GPS 1: probing for u-blox at 230400 baud",
// or "specified as" for a set type) and again at its first fix ("GPS 1:
// detected u-blox"; before 4.6, "detected as u-blox at 115200 baud").
const DETECTED =
  /^GPS (\d): (?:detected (?:as )?|probing for |specified as )(.+?)(?: at \d+ baud)?\s*$/
// Repeated by the prearm checks while a configured receiver is absent.
const NOT_FOUND = /^GPS (\d): was not found\s*$/
// "u-blox %s%s%d HW: %s SW: %s": the module and its space are optional.
const UBLOX = /^u-blox (?:(\S+) )?(\d) HW: (\S+) SW: (.+?)\s*$/

export function parseGpsBanner(text: string): GpsBannerLine | null {
  let m = DETECTED.exec(text)
  if (m) return { kind: 'detected', instance: Number(m[1]), driver: m[2]! }
  m = NOT_FOUND.exec(text)
  if (m) return { kind: 'notFound', instance: Number(m[1]) }
  m = UBLOX.exec(text)
  if (m)
    return { kind: 'ublox', instance: Number(m[2]), module: m[1] ?? null, hw: m[3]!, sw: m[4]! }
  return null
}

/** What one receiver has said about itself since connecting. */
export interface GpsIdentity {
  /** The driver's name: "u-blox", "NMEA", "DroneCAN1-125", "SITL". */
  driver: string | null
  /** The prearm checks have said it was not found. Cleared by a detection. */
  notFound: boolean
  module: string | null
  hw: string | null
  sw: string | null
}

const BLANK: GpsIdentity = { driver: null, notFound: false, module: null, hw: null, sw: null }

/** Receivers by number (1, 2) after `text`, or the same object when it says nothing new. */
export function withGpsBanner(
  current: Readonly<Record<number, GpsIdentity>>,
  text: string,
): Readonly<Record<number, GpsIdentity>> {
  const line = parseGpsBanner(text)
  if (!line) return current
  const was = current[line.instance] ?? BLANK
  const next: GpsIdentity =
    line.kind === 'detected'
      ? { ...was, driver: line.driver, notFound: false }
      : line.kind === 'notFound'
        ? { ...was, notFound: true }
        : { ...was, module: line.module, hw: line.hw, sw: line.sw }
  return { ...current, [line.instance]: next }
}

// AP_GPS_DroneCAN names its backend "DroneCAN<bus>-<node>".
const DRONECAN = /^DroneCAN(\d+)-(\d+)$/

/** A driver name as a person reads it. */
export function driverText(driver: string): string {
  const m = DRONECAN.exec(driver)
  return m ? `DroneCAN node ${m[2]} (bus ${m[1]})` : driver
}

/**
 * The u-blox generation from MON-VER's hardware version, as AP_GPS_UBLOX
 * tells F9 from M9 (both 00190000) by the software line. Null when unknown.
 */
export function ubloxGeneration(hw: string, sw: string): string | null {
  switch (hw) {
    case '00190000':
      return sw.startsWith('EXT CORE 1') ? 'F9' : sw.startsWith('EXT CORE 4') ? 'M9' : null
    case '000A0000':
      return 'M10'
    case '00080000':
      return 'M8'
    case '00070000':
      return '7'
    case '00040007':
      return '6'
    default:
      return null
  }
}

/** The receiver's name for the card: "u-blox ZED-F9P", "u-blox M8", "NMEA". */
export function receiverText(id: GpsIdentity): string | null {
  if (id.module) return `u-blox ${id.module}`
  if (id.hw && id.sw) {
    const gen = ubloxGeneration(id.hw, id.sw)
    if (gen) return `u-blox ${gen}`
  }
  return id.driver ? driverText(id.driver) : null
}
