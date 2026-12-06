import { describe, expect, it } from 'vitest'
import { updateResult } from './ParamSidebar'

describe('what the Update button reports', () => {
  it('says plainly when there was no internet', () => {
    expect(updateResult({ saved: 0, failed: 4, connected: false })).toBe(
      'No internet: nothing changed',
    )
  })
  it('counts a partial update, and confirms a whole one', () => {
    expect(updateResult({ saved: 3, failed: 1, connected: true })).toBe(
      'Updated 3 of 4 vehicle types',
    )
    expect(updateResult({ saved: 4, failed: 0, connected: false })).toBe(
      'Up to date for every vehicle type',
    )
  })
})
