// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { builtinParamMetadata, gunzipText } from './param-metadata-builtin'
import MODE_NAMES from '../protocol/mode-names.json'
import { modeKey } from '../protocol/modes'

// The copies built into the app, as scripts/pdef-snapshot.mjs wrote them.
const asset = (vehicle: string) =>
  readFileSync(path.resolve(__dirname, `../assets/pdef/${vehicle}.pdefz`))

/** Serve each built-in copy from disk where the app would fetch its URL. */
function serveAssets() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const vehicle = /(Copter|Plane|Rover|Sub)\.pdefz/.exec(String(url))?.[1]
      if (!vehicle) return new Response(null, { status: 404 })
      return new Response(asset(vehicle))
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the built-in parameter metadata', () => {
  it('describes each vehicle with its own meanings', async () => {
    serveAssets()
    const copter = await builtinParamMetadata('Copter')
    const plane = await builtinParamMetadata('Plane')
    expect(copter?.params.FLTMODE1?.values?.[5]).toBe('Loiter')
    expect(plane?.params.FLTMODE1?.values?.[5]).toBe('FBWA')
    // The same number, opposite actions: why one vehicle's copy never labels another.
    expect(copter?.params.BATT_FS_LOW_ACT?.values?.[1]).toBe('Land')
    expect(plane?.params.BATT_FS_LOW_ACT?.values?.[1]).toBe('RTL')
    expect(copter?.source).toMatchObject({ vehicle: 'Copter', release: null, origin: 'built-in' })
    expect(copter?.source.at).toBeGreaterThan(Date.parse('2026-01-01'))
    // Heli parameters are in the Copter file.
    expect(copter?.params.H_COL_MAX).toBeDefined()
  })

  it('has no copy for a vehicle it does not know', async () => {
    serveAssets()
    expect(await builtinParamMetadata('Tracker')).toBeNull()
  })

  it('reads text that was never gzipped', async () => {
    const bytes = new TextEncoder().encode('{"a":1}')
    expect(await gunzipText(bytes.buffer)).toBe('{"a":1}')
  })
})

describe('the mode tables against the built-in copies', () => {
  // When ArduPilot adds or renames a mode, run `npm run pdef:snapshot`; it
  // adds the mode to mode-names.json for its spelling to be checked.
  const cases = [
    ['Copter', 'copter', 'FLTMODE1'],
    ['Plane', 'plane', 'FLTMODE1'],
    ['Rover', 'rover', 'MODE1'],
  ] as const

  it.each(cases)(
    '%s: every published mode is in the table under the same name',
    async (v, t, p) => {
      serveAssets()
      const published = (await builtinParamMetadata(v))?.params[p]?.values ?? {}
      expect(Object.keys(published).length).toBeGreaterThan(5)
      const table: Record<string, string> = MODE_NAMES[t]
      for (const [num, name] of Object.entries(published)) {
        expect(
          table[num],
          `${v} mode ${num} (${name}) is missing from mode-names.json`,
        ).toBeDefined()
        expect(modeKey(table[num]!)).toBe(modeKey(name))
      }
    },
  )
})
