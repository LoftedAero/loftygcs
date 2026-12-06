// ArduPilot custom-mode numbers per vehicle type, with the app's own spelling
// of each name. The HEARTBEAT's MAV_TYPE picks which table applies, so these
// are right for the vehicle in front of us with or without a network.
//
// The tables live in mode-names.json. `npm run pdef:snapshot` checks them
// against ArduPilot's published FLTMODE1 (Rover: MODE1) choices and adds a
// mode ArduPilot gained under its published name, to be respelled by hand;
// a test fails while they disagree. Sub's come from ArduSub/mode.h, since
// no Sub parameter lists them.
import MODE_NAMES from './mode-names.json'

const COPTER: Record<number, string> = MODE_NAMES.copter
const PLANE: Record<number, string> = MODE_NAMES.plane
const ROVER: Record<number, string> = MODE_NAMES.rover
const SUB: Record<number, string> = MODE_NAMES.sub

/**
 * Modes a vehicle reports but that cannot be put on a mode switch, named for
 * the HUD and left out of a switch's choices: Plane starts in Initialising.
 */
const REPORTED_ONLY: Readonly<Record<string, readonly number[]>> = { plane: [16] }

/** MAV_TYPE_SUBMARINE. */
const MAV_TYPE_SUBMARINE = 12

// MAV_TYPE groupings. Copter covers all multirotors + heli; plane covers
// fixed wing + VTOL types (19-25 are quadplanes, which run ArduPlane).
const COPTER_TYPES = new Set([2, 3, 4, 13, 14, 15, 29])
const PLANE_TYPES = new Set([1, 16, 19, 20, 21, 22, 23, 24, 25])
const ROVER_TYPES = new Set([10, 11])

export type VehicleClass = 'copter' | 'plane' | 'rover' | 'other'

/** Broad family, for anything that needs to draw or reason about the airframe. */
export function vehicleClass(mavType: number): VehicleClass {
  if (COPTER_TYPES.has(mavType)) return 'copter'
  if (PLANE_TYPES.has(mavType)) return 'plane'
  if (ROVER_TYPES.has(mavType)) return 'rover'
  return 'other'
}

export function modeTable(mavType: number): Record<number, string> {
  if (COPTER_TYPES.has(mavType)) return COPTER
  if (PLANE_TYPES.has(mavType)) return PLANE
  if (ROVER_TYPES.has(mavType)) return ROVER
  if (mavType === MAV_TYPE_SUBMARINE) return SUB
  return {}
}

/**
 * A mode name compared without case, spaces, hyphens or underscores, so the
 * app's "Smart_RTL", ArduPilot's "SmartRTL" and a saved "smart rtl" match.
 */
export function modeKey(name: string): string {
  return name.toLowerCase().replace(/[\s_-]+/g, '')
}

/**
 * The choices for a mode-switch slot: the published choices for this
 * firmware (`published`, FLTMODE1's values) spelled as the app spells them,
 * or without those, the app's own table less the modes a switch cannot
 * select. A mode the firmware publishes and the table lacks keeps its
 * published name; a mode the table has and this firmware lacks is not offered.
 */
export function modeChoices(
  mavType: number,
  published?: Readonly<Record<number, string>>,
): Record<number, string> {
  const table = modeTable(mavType)
  if (published && Object.keys(published).length > 1) {
    const out: Record<number, string> = {}
    for (const [num, name] of Object.entries(published))
      out[Number(num)] = table[Number(num)] ?? name
    return out
  }
  const skip = new Set(REPORTED_ONLY[vehicleClass(mavType)] ?? [])
  const out: Record<number, string> = {}
  for (const [num, name] of Object.entries(table))
    if (!skip.has(Number(num))) out[Number(num)] = name
  return out
}

/**
 * The custom-mode number a named mode has on this vehicle, or undefined.
 *
 * The numbers differ by vehicle: Auto is 3 on Copter and 10 on Plane, RTL is
 * 6 and 11.
 */
export function modeNumberByName(mavType: number, name: string): number | undefined {
  const wanted = modeKey(name)
  for (const [num, label] of Object.entries(modeTable(mavType))) {
    if (modeKey(label) === wanted) return Number(num)
  }
  return undefined
}

export function modeName(mavType: number, customMode: number): string {
  return modeTable(mavType)[customMode] ?? `Mode ${customMode}`
}

export function vehicleTypeName(mavType: number): string {
  if (COPTER_TYPES.has(mavType)) return 'Copter'
  if (PLANE_TYPES.has(mavType)) return 'Plane'
  if (ROVER_TYPES.has(mavType)) return 'Rover'
  if (mavType === 12) return 'Sub'
  if (mavType === 6) return 'GCS'
  return `Type ${mavType}`
}
