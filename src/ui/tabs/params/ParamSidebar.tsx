import { useRef, useState } from 'react'
import { LaButton, LaHint, LaModal } from '../../components/La'
import { useParamStore } from '../../../stores/param-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useVehicleStore } from '../../../stores/vehicle-store'
import { eraseParameters, rebootAutopilot } from '../../../services/flight'
import VehicleParamActions from '../../components/VehicleParamActions'
import { metadataLabel } from '../../../services/param-metadata'
import { updateMetadata, type MetadataUpdate } from '../../../services/metadata-sync'
import ParamCompareModal from './ParamCompareModal'
import {
  compareParams,
  parseParamFile,
  sameValue,
  type CompareRow,
} from '../../../protocol/param-file'

// The Parameters page's actions column: vehicle actions, then file actions.
// Staged edits belong to the page (leaving with unwritten edits prompts), so
// the page carries its own Write.

export default function ParamSidebar() {
  return (
    <div className="app-col">
      <VehicleParamActions />

      <section className="app-col__group">
        <h3 className="app-col__head">File</h3>
        <CompareButton />
        <ImportButton />
        <ExportButton />
      </section>

      <section className="app-col__group">
        <h3 className="app-col__head">Defaults</h3>
        <ResetDefaultsButton />
      </section>

      <section className="app-col__group">
        <h3 className="app-col__head">Descriptions</h3>
        <UpdateDescriptions />
      </section>
    </div>
  )
}

/** Downloads the parameters as a Mission Planner style `.param` file. */
function saveParamFile() {
  const { entries, order } = useParamStore.getState()
  const lines = order.map((n) => `${n},${entries.get(n)?.value ?? 0}`)
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'loftgcs.param'
  a.click()
  URL.revokeObjectURL(a.href)
}

function ExportButton() {
  return (
    <LaButton variant="secondary" size="block" onClick={saveParamFile}>
      Save to file
    </LaButton>
  )
}

/**
 * Every parameter back to the firmware's default: erase, then reboot so the
 * defaults load. The dialog offers a saved copy first, since calibrations go
 * too and only a file brings them back.
 */
function ResetDefaultsButton() {
  const connected = useConnectionStore((s) => s.phase === 'connected')
  const fromFile = useParamStore((s) => s.source === 'file')
  const armed = useVehicleStore((s) => s.armed)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const reset = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await eraseParameters()
      if (result !== 0) {
        setError('The autopilot refused the reset.')
        return
      }
      setAsking(false)
      // The defaults load at boot. A rebooting vehicle often drops the link
      // before acking, so a rejection here is expected.
      void rebootAutopilot().catch(() => {})
    } catch {
      setError('The autopilot did not answer.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <LaButton
        variant="ghost"
        size="block"
        disabled={!connected || fromFile}
        onClick={() => {
          setError('')
          setAsking(true)
        }}
      >
        Reset to defaults
      </LaButton>

      <LaModal
        open={asking}
        narrow
        title="Reset every parameter to its default?"
        actions={
          <div className="la-prompt-actions">
            <LaButton
              variant="danger"
              size="block"
              disabled={busy || armed || !connected}
              onClick={() => void reset()}
            >
              {busy ? 'Resetting…' : 'Reset and reboot'}
            </LaButton>
            <LaButton variant="secondary" size="block" onClick={saveParamFile}>
              Save to file first
            </LaButton>
            <LaButton variant="ghost" size="block" onClick={() => setAsking(false)}>
              Cancel
            </LaButton>
          </div>
        }
      >
        {/* ArduPilot erases even while armed, so the app refuses. */}
        <p>
          {armed
            ? 'This vehicle is armed. Disarm before resetting.'
            : 'Calibrations and tuning are erased too.'}
        </p>
        {error && <LaHint error>{error}</LaHint>}
      </LaModal>
    </>
  )
}

/**
 * Load a file and show what it would change. Listed above Import, which
 * stages every difference unreviewed.
 */
function CompareButton() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<{
    name: string
    rows: CompareRow[]
    skipped: { line: number; text: string }[]
  } | null>(null)

  const onFile = async (file: File) => {
    const { entries, skipped } = parseParamFile(await file.text())
    setState({
      name: file.name,
      rows: compareParams(entries, useParamStore.getState().entries),
      skipped,
    })
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".param,.parm,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onFile(f)
          e.target.value = ''
        }}
      />
      <LaButton variant="secondary" size="block" onClick={() => fileRef.current?.click()}>
        Compare with file
      </LaButton>
      <ParamCompareModal
        open={state !== null}
        fileName={state?.name ?? ''}
        rows={state?.rows ?? []}
        skipped={state?.skipped ?? []}
        onClose={() => setState(null)}
      />
    </>
  )
}

/**
 * Take the whole file, unreviewed, after a warning that calibrations and
 * hardware-specific values belong to the aircraft they were measured on.
 */
function ImportButton() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [warning, setWarning] = useState(false)
  const [result, setResult] = useState<{
    file: string
    applied: number
    /** True when the file *became* the set rather than staging against one. */
    opened: boolean
    skipped: number
  } | null>(null)

  const onFile = async (file: File) => {
    const { entries, skipped } = parseParamFile(await file.text())
    const { entries: current, edit, loadedFile } = useParamStore.getState()

    // Nothing loaded: open the file as the parameter set. It is marked as a
    // file, so nothing offers to write it to an aircraft.
    if (current.size === 0) {
      loadedFile(
        // A file has no MAVLink types; assume REAL32, as Mission Planner does.
        // It only matters for a set that can be written, which a file cannot.
        entries.map((e) => ({ name: e.name, value: e.value, mavType: 9 })),
        file.name,
      )
      setResult({ file: file.name, applied: entries.length, opened: true, skipped: skipped.length })
      return
    }

    let applied = 0
    for (const e of entries) {
      const cur = current.get(e.name)
      if (cur && !sameValue(cur.value, e.value)) {
        edit(e.name, e.value)
        applied++
      }
    }
    setResult({ file: file.name, applied, opened: false, skipped: skipped.length })
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".param,.parm,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onFile(f)
          e.target.value = ''
        }}
      />
      <LaButton
        variant="ghost"
        size="block"
        onClick={() => {
          // With nothing loaded there is nothing to overwrite, so no warning.
          if (useParamStore.getState().entries.size === 0) fileRef.current?.click()
          else setWarning(true)
        }}
      >
        Import from file
      </LaButton>

      <LaModal
        open={warning}
        title="Import every parameter in the file?"
        actions={
          <>
            <LaButton variant="ghost" onClick={() => setWarning(false)}>
              Cancel
            </LaButton>
            <LaButton
              variant="secondary"
              onClick={() => {
                setWarning(false)
                fileRef.current?.click()
              }}
            >
              Continue
            </LaButton>
          </>
        }
      >
        {/* The risk, and the safer alternative. */}
        <p className="app-placeholder">
          This may overwrite calibrations and hardware-specific values. Only perform this action if
          you know it is safe for this parameter set.
        </p>
        <p className="app-placeholder">
          Use <strong>Compare with file</strong> to perform a selective import.
        </p>
      </LaModal>

      <LaModal
        open={result !== null}
        title={result?.opened ? 'Opened' : 'Imported'}
        actions={
          <LaButton variant="primary" onClick={() => setResult(null)}>
            Close
          </LaButton>
        }
      >
        <p className="app-placeholder">
          {result?.opened ? (
            `Opened ${result.applied} parameter${result.applied === 1 ? '' : 's'} from ${result.file}.`
          ) : (
            /* Names the column's buttons as labeled there. */
            <>
              Staged {result?.applied ?? 0} change{result?.applied === 1 ? '' : 's'} from{' '}
              {result?.file} - review and choose <strong>Write</strong> or <strong>Revert</strong>
            </>
          )}
        </p>
        {(result?.skipped ?? 0) > 0 && (
          <LaHint error>
            {result?.skipped} line{result?.skipped === 1 ? '' : 's'} could not be read.
          </LaHint>
        )}
      </LaModal>
    </>
  )
}

/** What an update did, in a few words. */
export function updateResult(r: MetadataUpdate): string {
  if (r.saved === 0 && !r.connected) return 'No internet: nothing changed'
  if (r.failed > 0) return `Updated ${r.saved} of ${r.saved + r.failed} vehicle types`
  return 'Up to date for every vehicle type'
}

/**
 * Which descriptions the parameters are shown with, and a button to fetch
 * the newest for every vehicle type before going somewhere without a network.
 * Never disabled for being offline: a field network with no internet still
 * reads as online, so the button tries and says what happened.
 */
function UpdateDescriptions() {
  const source = useParamStore((s) => s.metadataSource)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  // A result describes the copy it was about; a newer one, such as the fresh
  // copy that arrives when the network comes back, makes it stale.
  const [resultFor, setResultFor] = useState(source)
  if (resultFor !== source) {
    setResultFor(source)
    if (!busy) setResult(null)
  }
  const run = async () => {
    setBusy(true)
    setResult(null)
    setResult(updateResult(await updateMetadata()))
    setBusy(false)
  }
  return (
    <>
      <p className="app-col__note">
        {source ? `${source.vehicle}: ${metadataLabel(source)}` : 'None loaded'}
      </p>
      <LaButton variant="secondary" size="block" disabled={busy} onClick={() => void run()}>
        {busy ? 'Updating…' : 'Update descriptions'}
      </LaButton>
      {result && <p className="app-col__note">{result}</p>}
    </>
  )
}
