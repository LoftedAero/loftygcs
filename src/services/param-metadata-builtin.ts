import copterUrl from '../assets/pdef/Copter.pdefz?url'
import planeUrl from '../assets/pdef/Plane.pdefz?url'
import roverUrl from '../assets/pdef/Rover.pdefz?url'
import subUrl from '../assets/pdef/Sub.pdefz?url'
import { parsePdefJson, type ParamMetadataResult } from './param-metadata'

// The parameter metadata built into the app: the current release for each
// vehicle, as of the build (scripts/pdef-snapshot.mjs), for a vehicle first
// met without a network. Gzipped JSON in the server's own layout; a custom
// extension, since a server may add its own Content-Encoding to a ".gz".
// Fetched only for the vehicle connected.

const URLS: Readonly<Record<string, string>> = {
  Copter: copterUrl,
  Plane: planeUrl,
  Rover: roverUrl,
  Sub: subUrl,
}

/** Text from gzipped bytes; text that was never gzipped passes through. */
export async function gunzipText(bytes: ArrayBuffer): Promise<string> {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  if (head[0] !== 0x1f || head[1] !== 0x8b) return new TextDecoder().decode(bytes)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

/** The built-in copy for this vehicle, or null if there is none or it cannot be read. */
export async function builtinParamMetadata(
  vehicleName: string,
): Promise<ParamMetadataResult | null> {
  const url = URLS[vehicleName]
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const json = JSON.parse(await gunzipText(await res.arrayBuffer())) as Record<string, unknown>
    const at = typeof json.generated === 'string' ? Date.parse(json.generated) : NaN
    return {
      params: parsePdefJson(json),
      source: {
        vehicle: vehicleName,
        release: null,
        origin: 'built-in',
        at: Number.isFinite(at) ? at : null,
      },
    }
  } catch {
    return null
  }
}
