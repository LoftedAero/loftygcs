import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bestVersion,
  fetchParamMetadata,
  metadataLabel,
  owesRestart,
  parsePdefXml,
  parseVersionIndex,
  refreshSavedMetadata,
  savedParamMetadata,
} from './param-metadata'

// The XML below is copied from the published
// /Parameters/versioned/Copter/stable-4.5.7/apm.pdef.xml. Note that a Range
// is space separated, and <values> under a bitmask parameter lists mask
// values rather than bit numbers.

const XML = `<?xml version="1.0" encoding="utf-8"?>
<paramfile>
  <vehicles>
    <parameters name="ArduCopter">
      <param humanName="Throttle filter cutoff" name="ArduCopter:PILOT_THR_FILT" documentation="Throttle filter cutoff (Hz) - active whenever altitude control is inactive - 0 to disable" user="Advanced">
        <field name="Units">Hz</field>
        <field name="UnitText">hertz</field>
        <field name="Range">0 10</field>
        <field name="Increment">.5</field>
      </param>
      <param humanName="Pilot options" name="ArduCopter:PILOT_TKOFF_RPT" documentation="Options" user="Advanced">
        <values>
          <value code="0">None</value>
          <value code="1">Feedback from mid stick</value>
          <value code="2">High throttle cancels landing</value>
          <value code="4">Disarm on land detection</value>
        </values>
        <field name="Bitmask">0:Feedback from mid stick,1:High throttle cancels landing,2:Disarm on land detection</field>
      </param>
      <param humanName="Eeprom format version number" name="ArduCopter:FORMAT_VERSION" documentation="This value is incremented when changes are made" user="Advanced">
        <field name="ReadOnly">True</field>
      </param>
    </parameters>
  </vehicles>
  <libraries>
    <parameters name="ATC_">
      <param humanName="Yaw target slew rate" name="ATC_SLEW_YAW" documentation="Maximum rate the yaw target can be updated" user="Advanced">
        <field name="Units">cdeg/s</field>
        <field name="RebootRequired">True</field>
        <values>
          <value code="0">Disabled</value>
          <value code="1">Enabled</value>
        </values>
      </param>
    </parameters>
  </libraries>
</paramfile>`

describe('reading the versioned XML', () => {
  const meta = parsePdefXml(XML)

  it('drops the vehicle prefix, so names match what the vehicle sends', () => {
    // The wire calls it PILOT_THR_FILT; the file calls it
    // ArduCopter:PILOT_THR_FILT.
    expect(meta.PILOT_THR_FILT).toBeDefined()
    expect(meta['ArduCopter:PILOT_THR_FILT']).toBeUndefined()
    // Library parameters carry no prefix and must survive unchanged.
    expect(meta.ATC_SLEW_YAW).toBeDefined()
  })

  it('reads the human name, description and units', () => {
    expect(meta.PILOT_THR_FILT!.displayName).toBe('Throttle filter cutoff')
    expect(meta.PILOT_THR_FILT!.description).toMatch(/altitude control is inactive/)
    expect(meta.PILOT_THR_FILT!.units).toBe('Hz')
  })

  it('reads a range that is space separated, not two attributes', () => {
    // The JSON form is {low, high}; the XML is "0 10" in one element.
    expect(meta.PILOT_THR_FILT!.range).toEqual({ low: 0, high: 10 })
  })

  it('reads an increment written without a leading zero', () => {
    expect(meta.PILOT_THR_FILT!.increment).toBe(0.5)
  })

  it('prefers the Bitmask field over the values beside it', () => {
    // Both are present on a bitmask parameter: <values> lists 0,1,2,4 (mask
    // values) where Bitmask lists 0,1,2 (bit numbers).
    expect(meta.PILOT_TKOFF_RPT!.bitmask).toEqual({
      0: 'Feedback from mid stick',
      1: 'High throttle cancels landing',
      2: 'Disarm on land detection',
    })
    expect(meta.PILOT_TKOFF_RPT!.values).toBeUndefined()
  })

  it('reads values as an enumeration where there is no bitmask', () => {
    expect(meta.ATC_SLEW_YAW!.values).toEqual({ 0: 'Disabled', 1: 'Enabled' })
  })

  it('reads RebootRequired', () => {
    expect(meta.ATC_SLEW_YAW!.rebootRequired).toBe(true)
    expect(meta.PILOT_THR_FILT!.rebootRequired).toBeUndefined()
  })

  it('keeps a parameter that has nothing but a name', () => {
    expect(meta.FORMAT_VERSION).toBeDefined()
    expect(meta.FORMAT_VERSION!.range).toBeUndefined()
  })

  it('refuses something that is not the file it was given', () => {
    expect(() => parsePdefXml('<<< not xml')).toThrow(/XML/)
  })
})

describe('finding the published versions', () => {
  const index = `<html><body><h1>Index of /Parameters/versioned/Copter</h1>
    <a href="/Parameters/versioned/">Parent</a>
    <a href="stable-4.4.4/">stable-4.4.4/</a>
    <a href="stable-4.5.0/">stable-4.5.0/</a>
    <a href="stable-4.5.7/">stable-4.5.7/</a>
    <a href="stable-4.6.0/">stable-4.6.0/</a>
    </body></html>`

  it('harvests the version directories from the listing', () => {
    expect(parseVersionIndex(index).sort()).toEqual(['4.4.4', '4.5.0', '4.5.7', '4.6.0'])
  })

  it('is not confused by an empty or unrelated page', () => {
    expect(parseVersionIndex('<html>nothing here</html>')).toEqual([])
  })
})

describe('choosing which version to ask for', () => {
  const available = ['4.4.4', '4.5.0', '4.5.7', '4.6.0']

  it('takes the exact version when it is published', () => {
    expect(bestVersion(available, { major: 4, minor: 5, patch: 7 })).toBe('4.5.7')
  })

  it('rounds down, never up', () => {
    // 4.5.9 has no published metadata; round down to 4.5.7, not up to a
    // newer release.
    expect(bestVersion(available, { major: 4, minor: 5, patch: 9 })).toBe('4.5.7')
    expect(bestVersion(available, { major: 4, minor: 5, patch: 3 })).toBe('4.5.0')
  })

  it('crosses a minor version to find the nearest older one', () => {
    expect(bestVersion(available, { major: 4, minor: 4, patch: 9 })).toBe('4.4.4')
  })

  it('compares numbers, not strings', () => {
    // "4.10.0" sorts before "4.9.0" as text and after it as a version.
    expect(bestVersion(['4.9.0', '4.10.0'], { major: 4, minor: 10, patch: 0 })).toBe('4.10.0')
    expect(bestVersion(['4.9.0', '4.10.0'], { major: 4, minor: 9, patch: 5 })).toBe('4.9.0')
  })

  it('has no answer for firmware older than anything published', () => {
    expect(bestVersion(available, { major: 3, minor: 6, patch: 0 })).toBeNull()
    expect(bestVersion([], { major: 4, minor: 5, patch: 7 })).toBeNull()
  })
})

describe('owesRestart', () => {
  const flagged = { rebootRequired: true }

  it('follows the metadata', () => {
    expect(owesRestart('FRAME_CLASS', 1, 2, flagged)).toBe(true)
    expect(owesRestart('PILOT_THR_FILT', 0, 5, {})).toBe(false)
    expect(owesRestart('PILOT_THR_FILT', 0, 5, undefined)).toBe(false)
  })

  it('lets an output function change that applies live go without one', () => {
    expect(owesRestart('SERVO9_FUNCTION', 0, 28, flagged)).toBe(false)
    expect(owesRestart('SERVO1_FUNCTION', 0, 33, flagged)).toBe(true)
    // Without the vehicle's value there is nothing to judge by.
    expect(owesRestart('SERVO9_FUNCTION', undefined, 28, flagged)).toBe(true)
  })
})

// A Cache API and a network for the fallback order: the network answers only
// what `online` holds, and the cache keeps whatever the code puts in it.
const BASE = 'https://autotest.ardupilot.org/Parameters'
const COPTER_JSON = JSON.stringify({ FLTMODE: { FLTMODE1: { Values: { '5': 'Loiter' } } } })
const PLANE_JSON = JSON.stringify({ FLTMODE: { FLTMODE1: { Values: { '5': 'FBWA' } } } })
const INDEX = '<a href="stable-4.5.7/">stable-4.5.7/</a> <a href="stable-4.6.2/">stable-4.6.2/</a>'

function world(online: Record<string, string>) {
  const store = new Map<string, Response>()
  const cache = {
    put: async (url: string, res: Response) => void store.set(url, res),
    match: async (url: string) => store.get(url)?.clone(),
    keys: async () => [...store.keys()].map((url) => ({ url })),
  }
  vi.stubGlobal('caches', { open: async () => cache })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!(url in online)) throw new TypeError('Failed to fetch')
      return new Response(online[url])
    }),
  )
  return {
    goOffline: () => {
      for (const k of Object.keys(online)) delete online[k]
    },
    store,
  }
}

const fw = (major: number, minor: number, patch: number) => ({ major, minor, patch, type: 255 })

describe('metadata without a network', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps every download and serves it later, for that vehicle only', async () => {
    const w = world({ [`${BASE}/ArduPlane/apm.pdef.json`]: PLANE_JSON })
    await fetchParamMetadata('Plane', null)
    w.goOffline()
    const plane = await savedParamMetadata('Plane', null)
    expect(plane?.params.FLTMODE1?.values?.[5]).toBe('FBWA')
    expect(plane?.source).toMatchObject({ vehicle: 'Plane', origin: 'saved', release: null })
    expect(plane?.source.at).toBeGreaterThan(0)
    // The field: a copter never met online has no saved copy, never the plane's.
    expect(await savedParamMetadata('Copter', fw(4, 6, 2))).toBeNull()
    await expect(fetchParamMetadata('Copter', null)).rejects.toThrow()
  })

  it('prefers the vehicle’s release, then the nearest older one, then the current release', async () => {
    const xml = (label: string) =>
      `<paramfile><vehicles><parameters name="ArduCopter"><param name="ArduCopter:FLTMODE1" humanName="${label}"/></parameters></vehicles></paramfile>`
    const w = world({
      [`${BASE}/versioned/Copter/`]: INDEX,
      [`${BASE}/versioned/Copter/stable-4.5.7/apm.pdef.xml`]: xml('457'),
      [`${BASE}/ArduCopter/apm.pdef.json`]: COPTER_JSON,
    })
    expect((await fetchParamMetadata('Copter', fw(4, 5, 7))).source.release).toBe('4.5.7')
    await fetchParamMetadata('Copter', null)
    w.goOffline()
    // 4.6.2 was never saved; 4.5.7 is the nearest older.
    const newer = await savedParamMetadata('Copter', fw(4, 6, 2))
    expect(newer?.source.release).toBe('4.5.7')
    expect(newer?.params.FLTMODE1?.displayName).toBe('457')
    // Older than anything saved: the current release.
    expect((await savedParamMetadata('Copter', fw(4, 4, 0)))?.source.release).toBeNull()
    expect((await savedParamMetadata('Copter', null))?.params.FLTMODE1?.values?.[5]).toBe('Loiter')
  })

  it('refreshes every vehicle’s current release, and says how many came', async () => {
    const w = world({
      [`${BASE}/ArduCopter/apm.pdef.json`]: COPTER_JSON,
      [`${BASE}/ArduPlane/apm.pdef.json`]: PLANE_JSON,
    })
    expect(await refreshSavedMetadata()).toEqual({ saved: 2, failed: 2 })
    w.goOffline()
    expect(await savedParamMetadata('Copter', null)).not.toBeNull()
    expect(await savedParamMetadata('Plane', null)).not.toBeNull()
  })
})

describe('naming the metadata in use', () => {
  const at = Date.parse('2026-12-06T12:00:00')
  it('says the release, and where an old copy came from', () => {
    expect(metadataLabel({ vehicle: 'Copter', release: '4.6.2', origin: 'downloaded', at })).toBe(
      'ArduPilot 4.6.2',
    )
    expect(metadataLabel({ vehicle: 'Copter', release: '4.6.2', origin: 'saved', at })).toBe(
      'ArduPilot 4.6.2 · saved Dec 6',
    )
    expect(metadataLabel({ vehicle: 'Copter', release: null, origin: 'built-in', at })).toBe(
      'ArduPilot current release · built-in, Dec 2026',
    )
  })
})
