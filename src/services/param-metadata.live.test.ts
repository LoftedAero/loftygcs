import { describe, expect, it } from 'vitest'
import { fetchParamMetadata } from './param-metadata'

// Runs against the real autotest.ardupilot.org to catch path changes. The
// versioned tree spells vehicles differently from the current one and
// publishes XML where the current one publishes JSON. Parsing has its own
// fixture tests.
//
// Skipped unless requested:
//   NET=1 npm test

const live = process.env.NET === '1' ? describe : describe.skip

live('parameter metadata, live', () => {
  it('fetches metadata matched to a firmware version', async () => {
    const { params, source } = await fetchParamMetadata('Copter', {
      major: 4,
      minor: 5,
      patch: 7,
      type: 255,
    })
    expect(source).toMatchObject({ vehicle: 'Copter', release: '4.5.7', origin: 'downloaded' })
    // A Copter has well over a thousand documented parameters.
    expect(Object.keys(params).length).toBeGreaterThan(1000)
    // Names arrive as the vehicle sends them, not as the file spells them.
    expect(params.SYSID_THISMAV).toBeDefined()
    expect(params.ATC_SLEW_YAW?.units).toBeTruthy()
    expect(params.FLTMODE1?.values).toBeDefined()
  }, 120000)

  it('rounds down to the newest published version that is not newer', async () => {
    // 4.5.99 has never existed; the answer must be a real 4.5.x.
    const { source } = await fetchParamMetadata('Copter', {
      major: 4,
      minor: 5,
      patch: 99,
      type: 255,
    })
    expect(source.release).toMatch(/^4\.5\.\d+$/)
  }, 120000)

  it('falls back to the current release for firmware older than anything published', async () => {
    const { params, source } = await fetchParamMetadata('Copter', {
      major: 3,
      minor: 2,
      patch: 1,
      type: 255,
    })
    expect(source.release).toBeNull()
    expect(Object.keys(params).length).toBeGreaterThan(1000)
  }, 120000)
})

live('the current-release paths, live', () => {
  // A browser cannot follow the server's redirects (they carry no CORS
  // header; Rover/ went to APMrover2/), so each path must answer directly.
  it.each(['ArduCopter', 'ArduPlane', 'APMrover2', 'ArduSub'])(
    '%s answers without a redirect',
    async (dir) => {
      const res = await fetch(`https://autotest.ardupilot.org/Parameters/${dir}/apm.pdef.json`, {
        method: 'HEAD',
        redirect: 'manual',
      })
      expect(res.status).toBe(200)
      expect(res.headers.get('access-control-allow-origin')).toBe('*')
    },
    60000,
  )
})

live('the built-in metadata, live', () => {
  // Fails when ArduPilot's current release has moved on from the copy built
  // into the app in a way that matters: run `npm run pdef:snapshot`.
  it.each(['Copter', 'Plane', 'Rover'] as const)(
    '%s: the built-in copy lists the same modes as the current release',
    async (vehicle) => {
      const { readFileSync } = await import('node:fs')
      const { gunzipSync } = await import('node:zlib')
      const { resolve } = await import('node:path')
      const built = JSON.parse(
        gunzipSync(readFileSync(resolve(__dirname, `../assets/pdef/${vehicle}.pdefz`))).toString(),
      ) as { params: Record<string, { Values?: Record<string, string> }> }
      const { params } = await fetchParamMetadata(vehicle, null)
      const p = vehicle === 'Rover' ? 'MODE1' : 'FLTMODE1'
      expect(Object.keys(built.params[p]?.Values ?? {})).toEqual(
        Object.keys(params[p]?.values ?? {}),
      )
    },
    120000,
  )
})
