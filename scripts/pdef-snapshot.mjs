// Refreshes the parameter metadata built into the app and checks the mode
// tables against it. Run before a release (docs/releasing.md):
//
//   npm run pdef:snapshot
//
// Writes src/assets/pdef/<Vehicle>.pdefz: the current release's apm.pdef.json
// for each vehicle, trimmed to the fields the app reads and gzipped. Then
// compares src/protocol/mode-names.json with the published mode choices: a
// mode ArduPilot added is added under its published name, to be respelled by
// hand; a published name that differs beyond case, spaces and underscores is
// reported and left alone.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'https://autotest.ardupilot.org/Parameters'
// The app's vehicle name, the server's, and the parameter that lists the modes.
const VEHICLES = [
  { name: 'Copter', pdef: 'ArduCopter', table: 'copter', modes: 'FLTMODE1' },
  { name: 'Plane', pdef: 'ArduPlane', table: 'plane', modes: 'FLTMODE1' },
  { name: 'Rover', pdef: 'APMrover2', table: 'rover', modes: 'MODE1' },
  { name: 'Sub', pdef: 'ArduSub', table: null, modes: null },
]
const KEEP = [
  'DisplayName',
  'Description',
  'Units',
  'Range',
  'Values',
  'Bitmask',
  'RebootRequired',
  'Increment',
]

const modeKey = (s) => s.toLowerCase().replace(/[\s_-]+/g, '')
const tablesPath = path.join(ROOT, 'src/protocol/mode-names.json')
const tables = JSON.parse(readFileSync(tablesPath, 'utf8'))
const generated = new Date().toISOString().slice(0, 10)
let tablesChanged = false
const notes = []

for (const v of VEHICLES) {
  const res = await fetch(`${BASE}/${v.pdef}/apm.pdef.json`)
  if (!res.ok) throw new Error(`${v.name}: HTTP ${res.status}`)
  const raw = await res.json()
  const params = {}
  for (const group of Object.values(raw)) {
    if (!group || typeof group !== 'object') continue
    for (const [name, entry] of Object.entries(group)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      const kept = {}
      for (const k of KEEP) if (entry[k] !== undefined) kept[k] = entry[k]
      params[name] = kept
    }
  }
  const sorted = Object.fromEntries(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)))
  const body = JSON.stringify({ generated, vehicle: v.name, params: sorted })
  // gzipSync writes no timestamp, so an unchanged release gives unchanged bytes.
  const out = path.join(ROOT, `src/assets/pdef/${v.name}.pdefz`)
  writeFileSync(out, gzipSync(body, { level: 9 }))
  console.log(
    `${v.name}: ${Object.keys(sorted).length} parameters, ${(readFileSync(out).length / 1024).toFixed(0)} kB`,
  )

  if (!v.table) continue
  const published = params[v.modes]?.Values
  if (!published || typeof published !== 'object') {
    notes.push(`${v.name}: ${v.modes} lists no modes; the table was not checked`)
    continue
  }
  const table = tables[v.table]
  for (const [num, name] of Object.entries(published)) {
    if (table[num] === undefined) {
      table[num] = name
      tablesChanged = true
      notes.push(`${v.name}: added mode ${num} "${name}"; check its spelling in mode-names.json`)
    } else if (modeKey(table[num]) !== modeKey(name)) {
      notes.push(
        `${v.name}: mode ${num} is "${table[num]}" here and "${name}" in ArduPilot; renamed?`,
      )
    }
  }
  tables[v.table] = Object.fromEntries(
    Object.entries(table).sort(([a], [b]) => Number(a) - Number(b)),
  )
}

if (tablesChanged) writeFileSync(tablesPath, JSON.stringify(tables, null, 2) + '\n')
console.log(notes.length ? notes.join('\n') : 'Mode tables match the published choices.')
