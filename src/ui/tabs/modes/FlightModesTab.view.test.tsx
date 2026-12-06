import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import FlightModesTab from './FlightModesTab'
import { useConnectionStore } from '../../../stores/connection-store'
import { useParamStore } from '../../../stores/param-store'
import { useVehicleStore } from '../../../stores/vehicle-store'

// What the mode switch's dropdowns offer, whatever metadata is loaded: the
// field, where a copter met offline used to be labeled with a plane's modes.

const QUAD = 2

function copterWithModes(metadata: Partial<ReturnType<typeof useParamStore.getState>> = {}) {
  act(() => {
    useConnectionStore.setState({ phase: 'connected', error: null })
    useVehicleStore.setState({ present: true, vehicleType: QUAD, rcChannels: [] })
    useParamStore.getState().loaded(
      [1, 2, 3, 4, 5, 6].map((n) => ({
        name: `FLTMODE${n}`,
        value: n === 1 ? 5 : 0,
        mavType: 9,
      })),
    )
    useParamStore.setState(metadata)
  })
}

/** Slot 1's dropdown: what it shows and what it offers. */
function slotOne() {
  const select = document.querySelectorAll('select')[0] as HTMLSelectElement
  return {
    shown: select.selectedOptions[0]?.textContent,
    offered: [...select.options].map((o) => o.textContent),
  }
}

beforeEach(() => {
  useParamStore.getState().reset()
  useParamStore.setState({ metadata: {}, metadataSource: null })
  useVehicleStore.getState().reset()
})
afterEach(() => {
  cleanup()
  useConnectionStore.setState({ phase: 'idle', error: null })
})

describe('the mode switch on a copter', () => {
  it('names the modes from the copter’s own table with no metadata at all', () => {
    copterWithModes()
    render(<FlightModesTab />)
    const slot = slotOne()
    expect(slot.shown).toBe('Loiter')
    expect(slot.offered).toContain('PosHold')
    expect(slot.offered).not.toContain('FBWA')
  })

  it('never takes a plane’s names for a copter’s numbers', () => {
    copterWithModes({
      metadata: { FLTMODE1: { values: { 0: 'Manual', 5: 'FBWA', 6: 'FBWB' } } },
    })
    render(<FlightModesTab />)
    expect(slotOne().shown).toBe('Loiter')
  })
})
