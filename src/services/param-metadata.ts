// Official ArduPilot parameter metadata (descriptions, ranges, bitmasks,
// units), generated from the firmware's own source by param_parse.py.
//
// Matched to the vehicle's firmware version where possible, since parameters
// are added, renamed and rescaled between releases. When the version is
// unknown or unpublished, the current release's metadata is used and the
// screen says so.
//
// autotest.ardupilot.org publishes one format per path, with the vehicle
// spelled differently in each tree, so both readers live here:
//
//   /Parameters/<ArduCopter>/apm.pdef.json          the current release
//   /Parameters/versioned/<Copter>/stable-4.5.7/apm.pdef.xml   a release
//
// Every download is kept with the Cache API. Without a network the best copy
// at hand is used: the vehicle's own release, the nearest older release, the
// current release, then the copy built into the app (assets/pdef). The same
// parameter means different things on different vehicles (FLTMODE1's 5 is
// FBWA on a plane and Loiter on a copter), so a copy is only ever used for the
// vehicle it describes.

import type { FirmwareVersion } from '../protocol/types'
import { isServoFunction, servoFunctionAppliesLive } from '../protocol/servo-function'

export interface ParamMeta {
  displayName?: string
  description?: string
  units?: string
  range?: { low: number; high: number }
  values?: Record<number, string>
  bitmask?: Record<number, string>
  rebootRequired?: boolean
  increment?: number
}

/**
 * Whether writing `to` over the vehicle's `from` leaves a restart owed: the
 * metadata's flag, except where the firmware is known to apply that change
 * live (`servo-function.ts`).
 */
export function owesRestart(
  name: string,
  from: number | undefined,
  to: number,
  meta: ParamMeta | undefined,
): boolean {
  if (!meta?.rebootRequired) return false
  if (from !== undefined && isServoFunction(name)) return !servoFunctionAppliesLive(from, to)
  return true
}

const VEHICLE_TO_PDEF: Record<string, string> = {
  Copter: 'ArduCopter',
  Plane: 'ArduPlane',
  // Not "Rover": that path redirects here, and the redirect carries no CORS
  // header, so a browser cannot follow it.
  Rover: 'APMrover2',
  Sub: 'ArduSub',
}

/** The versioned tree names vehicles differently from the current one. */
const VEHICLE_TO_VERSIONED: Record<string, string> = {
  Copter: 'Copter',
  Plane: 'Plane',
  Rover: 'Rover',
  Sub: 'Sub',
  Tracker: 'Tracker',
}

const BASE = 'https://autotest.ardupilot.org/Parameters'

const CACHE_NAME = 'loftgcs-pdef'

function parseKeyedList(raw: unknown): Record<number, string> | undefined {
  // The generator emits either {"0": "Disabled", ...} or "0:Disabled,1:...".
  if (raw && typeof raw === 'object') {
    const out: Record<number, string> = {}
    for (const [k, v] of Object.entries(raw)) out[Number(k)] = String(v)
    return out
  }
  if (typeof raw === 'string' && raw.includes(':')) {
    const out: Record<number, string> = {}
    for (const part of raw.split(',')) {
      const [k, ...rest] = part.split(':')
      if (k !== undefined && rest.length) out[Number(k.trim())] = rest.join(':').trim()
    }
    return out
  }
  return undefined
}

function normalizeEntry(raw: Record<string, unknown>): ParamMeta {
  const meta: ParamMeta = {}
  if (typeof raw.DisplayName === 'string') meta.displayName = raw.DisplayName
  if (typeof raw.Description === 'string') meta.description = raw.Description
  if (typeof raw.Units === 'string') meta.units = raw.Units
  if (raw.Range && typeof raw.Range === 'object') {
    const r = raw.Range as { low?: unknown; high?: unknown }
    const low = Number(r.low)
    const high = Number(r.high)
    if (Number.isFinite(low) && Number.isFinite(high)) meta.range = { low, high }
  }
  const values = parseKeyedList(raw.Values)
  if (values) meta.values = values
  const bitmask = parseKeyedList(raw.Bitmask)
  if (bitmask) meta.bitmask = bitmask
  if (raw.RebootRequired === 'True' || raw.RebootRequired === true) meta.rebootRequired = true
  const inc = Number(raw.Increment)
  if (Number.isFinite(inc) && inc > 0) meta.increment = inc
  return meta
}

/**
 * A request whose connection failed is sent once more. A connection the
 * server closed while it sat idle fails at once ("other side closed"): Node's
 * fetch reuses it after the 2 MB XML's parse, which every second live test
 * hit. A failed request would otherwise mean the wrong release's metadata.
 */
const fetchTwice = (url: string) => fetch(url).catch(() => fetch(url))

/** When a saved copy was downloaded, kept beside it since a cached response has no reliable date. */
const SAVED_AT = 'x-loftgcs-saved-at'

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE_NAME)
  } catch {
    // Cache API unavailable (some contexts): downloads still work, unsaved.
    return null
  }
}

/** A fresh copy from the server, saved for later, or null without one. */
async function download(url: string): Promise<{ text: string; at: number } | null> {
  const res = await fetchTwice(url).catch(() => null)
  if (!res?.ok) return null
  const text = await res.text()
  const at = Date.now()
  const cache = await openCache()
  await cache?.put(url, new Response(text, { headers: { [SAVED_AT]: String(at) } })).catch(() => {})
  return { text, at }
}

/** A copy downloaded earlier, or null. */
async function saved(url: string): Promise<{ text: string; at: number | null } | null> {
  const cache = await openCache()
  const hit = await cache?.match(url).catch(() => undefined)
  if (!hit) return null
  const at = Number(hit.headers.get(SAVED_AT))
  return { text: await hit.text(), at: Number.isFinite(at) && at > 0 ? at : null }
}

/** Every saved file's URL. */
async function savedUrls(): Promise<string[]> {
  const cache = await openCache()
  const keys = await cache?.keys().catch(() => [])
  return (keys ?? []).map((r) => r.url)
}

/**
 * Which published version to ask for: the newest release not newer than the
 * vehicle's. A newer one would describe parameters this firmware lacks.
 */
export function bestVersion(
  available: readonly string[],
  want: { major: number; minor: number; patch: number },
): string | null {
  const rank = (v: string) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v)
    return m ? Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]) : -1
  }
  const target = want.major * 1e6 + want.minor * 1e3 + want.patch
  let best: string | null = null
  let bestRank = -1
  for (const v of available) {
    const r = rank(v)
    if (r < 0 || r > target) continue
    if (r > bestRank) {
      bestRank = r
      best = v
    }
  }
  return best
}

/** The stable versions the server publishes metadata for, newest last. */
export function parseVersionIndex(html: string): string[] {
  // Scrapes directory names from the index page rather than parsing its format.
  const out = new Set<string>()
  for (const m of html.matchAll(/stable-(\d+\.\d+\.\d+)\//g)) out.add(m[1]!)
  return [...out]
}

async function versionedUrl(
  vehicleName: string,
  firmware: FirmwareVersion,
): Promise<{ url: string; label: string } | null> {
  const dir = VEHICLE_TO_VERSIONED[vehicleName]
  if (!dir) return null
  const index = `${BASE}/versioned/${dir}/`
  const res = await download(index)
  const version = res ? bestVersion(parseVersionIndex(res.text), firmware) : null
  return version ? { url: `${index}stable-${version}/apm.pdef.xml`, label: version } : null
}

/**
 * Reads the XML form: one <param> per parameter with <field> children and a
 * <values> block. Vehicle parameters are prefixed ("ArduCopter:SYSID_THISMAV")
 * and library ones are not, so the prefix is stripped.
 */
export function parsePdefXml(text: string): Record<string, ParamMeta> {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('parameter metadata is not readable XML')
  }
  const out: Record<string, ParamMeta> = {}
  for (const el of doc.getElementsByTagName('param')) {
    const raw = el.getAttribute('name')
    if (!raw) continue
    const name = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw
    const meta: ParamMeta = {}
    const humanName = el.getAttribute('humanName')
    const documentation = el.getAttribute('documentation')
    if (humanName) meta.displayName = humanName
    if (documentation) meta.description = documentation

    const fields = new Map<string, string>()
    for (const f of el.getElementsByTagName('field')) {
      const key = f.getAttribute('name')
      if (key) fields.set(key, (f.textContent ?? '').trim())
    }
    const units = fields.get('Units')
    if (units) meta.units = units
    const range = fields.get('Range')
    if (range) {
      // "0 10", space separated, unlike the JSON's {low, high}.
      const [low, high] = range.split(/\s+/).map(Number)
      if (Number.isFinite(low) && Number.isFinite(high)) meta.range = { low: low!, high: high! }
    }
    const increment = Number(fields.get('Increment'))
    if (Number.isFinite(increment) && increment > 0) meta.increment = increment
    if (fields.get('RebootRequired') === 'True') meta.rebootRequired = true

    const bitmask = parseKeyedList(fields.get('Bitmask'))
    if (bitmask) meta.bitmask = bitmask

    // For a bitmask parameter <values> lists mask values, not bit numbers,
    // so it is read only when there is no Bitmask field.
    if (!bitmask) {
      const values: Record<number, string> = {}
      for (const v of el.getElementsByTagName('value')) {
        const code = Number(v.getAttribute('code'))
        if (Number.isFinite(code)) values[code] = (v.textContent ?? '').trim()
      }
      if (Object.keys(values).length > 0) meta.values = values
    }
    out[name] = meta
  }
  return out
}

/** Read the JSON form: { "GROUP_": { "PARAM": {...} }, "json": version }. */
export function parsePdefJson(json: Record<string, unknown>): Record<string, ParamMeta> {
  const flat: Record<string, ParamMeta> = {}
  for (const group of Object.values(json)) {
    if (!group || typeof group !== 'object') continue
    for (const [name, entry] of Object.entries(group)) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        flat[name] = normalizeEntry(entry as Record<string, unknown>)
      }
    }
  }
  return flat
}

/** Where a set of metadata came from, for the screen to say. */
export interface MetadataSource {
  /** The vehicle it describes, as `vehicleTypeName` spells it ("Copter"). */
  vehicle: string
  /** The release ("4.5.7"), or null for the current release. */
  release: string | null
  origin: 'downloaded' | 'saved' | 'built-in'
  /** When the copy was downloaded, or the built-in copy made; null if unknown. */
  at: number | null
}

export interface ParamMetadataResult {
  params: Record<string, ParamMeta>
  source: MetadataSource
}

/** "ArduPilot 4.5.7", "ArduPilot 4.5.7 · saved Dec 6", "ArduPilot current release · built-in, Dec 2026". */
export function metadataLabel(s: MetadataSource): string {
  const release = `ArduPilot ${s.release ?? 'current release'}`
  if (s.origin === 'downloaded') return release
  const date =
    s.at === null
      ? ''
      : new Date(s.at).toLocaleDateString('en-US', {
          month: 'short',
          ...(s.origin === 'saved' ? { day: 'numeric' } : { year: 'numeric' }),
        })
  if (s.origin === 'saved') return date ? `${release} · saved ${date}` : `${release} · saved`
  return date ? `${release} · built-in, ${date}` : `${release} · built-in`
}

/**
 * A fresh download matched to the firmware: its release, else the current
 * release. Throws without a network; `savedParamMetadata` is the fallback.
 */
export async function fetchParamMetadata(
  vehicleName: string,
  firmware: FirmwareVersion | null,
): Promise<ParamMetadataResult> {
  const pdefVehicle = VEHICLE_TO_PDEF[vehicleName]
  if (!pdefVehicle) throw new Error(`no published metadata for ${vehicleName}`)

  if (firmware && firmware.major > 0) {
    const match = await versionedUrl(vehicleName, firmware)
    const got = match ? await download(match.url) : null
    if (match && got) {
      try {
        return {
          params: parsePdefXml(got.text),
          source: { vehicle: vehicleName, release: match.label, origin: 'downloaded', at: got.at },
        }
      } catch {
        // Unreadable: fall back to the current release.
      }
    }
  }

  const got = await download(`${BASE}/${pdefVehicle}/apm.pdef.json`)
  if (!got) throw new Error(`no network for ${vehicleName} metadata`)
  return {
    params: parsePdefJson(JSON.parse(got.text) as Record<string, unknown>),
    source: { vehicle: vehicleName, release: null, origin: 'downloaded', at: got.at },
  }
}

/**
 * The best copy saved earlier for this vehicle: its release or the nearest
 * older one, else the current release; null when nothing was ever saved.
 */
export async function savedParamMetadata(
  vehicleName: string,
  firmware: FirmwareVersion | null,
): Promise<ParamMetadataResult | null> {
  const pdefVehicle = VEHICLE_TO_PDEF[vehicleName]
  if (!pdefVehicle) return null
  const dir = VEHICLE_TO_VERSIONED[vehicleName]
  if (firmware && firmware.major > 0 && dir) {
    const prefix = `${BASE}/versioned/${dir}/stable-`
    const releases = (await savedUrls())
      .filter((u) => u.startsWith(prefix) && u.endsWith('/apm.pdef.xml'))
      .map((u) => u.slice(prefix.length, -'/apm.pdef.xml'.length))
    const release = bestVersion(releases, firmware)
    const hit = release ? await saved(`${prefix}${release}/apm.pdef.xml`) : null
    if (release && hit) {
      try {
        return {
          params: parsePdefXml(hit.text),
          source: { vehicle: vehicleName, release, origin: 'saved', at: hit.at },
        }
      } catch {
        // A damaged copy: try the next.
      }
    }
  }
  const hit = await saved(`${BASE}/${pdefVehicle}/apm.pdef.json`)
  if (!hit) return null
  try {
    return {
      params: parsePdefJson(JSON.parse(hit.text) as Record<string, unknown>),
      source: { vehicle: vehicleName, release: null, origin: 'saved', at: hit.at },
    }
  } catch {
    return null
  }
}

/** Every vehicle the server publishes metadata for, as `vehicleTypeName` spells them. */
export const METADATA_VEHICLES = Object.keys(VEHICLE_TO_PDEF)

/**
 * Download and save the current release for every vehicle, and each
 * versioned index, so a vehicle first met without a network still has a
 * recent copy. Resolves with how many vehicles were saved.
 */
export async function refreshSavedMetadata(): Promise<{ saved: number; failed: number }> {
  let ok = 0
  for (const vehicle of METADATA_VEHICLES) {
    const got = await download(`${BASE}/${VEHICLE_TO_PDEF[vehicle]}/apm.pdef.json`)
    const dir = VEHICLE_TO_VERSIONED[vehicle]
    if (dir) await download(`${BASE}/versioned/${dir}/`)
    if (got) ok++
  }
  return { saved: ok, failed: METADATA_VEHICLES.length - ok }
}
