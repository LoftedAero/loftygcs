import { describe, expect, it } from 'vitest'
import { modeChoices, modeKey, modeName, modeNumberByName } from './modes'

const QUAD = 2
const PLANE = 1
const ROVER = 10
const SUB = 12

describe('mode names', () => {
  it('match without case, spaces or underscores', () => {
    expect(modeKey('Smart_RTL')).toBe(modeKey('SmartRTL'))
    expect(modeKey('Loiter to QLand')).toBe(modeKey('LOITER_TO_QLAND'))
    expect(modeNumberByName(ROVER, 'SmartRTL')).toBe(12)
    expect(modeNumberByName(ROVER, 'smart rtl')).toBe(12)
    expect(modeNumberByName(PLANE, 'QHOVER')).toBe(18)
  })

  it('name the modes a vehicle reports, Plane’s newest and Sub’s included', () => {
    expect(modeName(PLANE, 27)).toBe('Glide')
    expect(modeName(PLANE, 16)).toBe('Initialising')
    expect(modeName(SUB, 19)).toBe('Manual')
    expect(modeName(SUB, 2)).toBe('AltHold')
    expect(modeName(QUAD, 99)).toBe('Mode 99')
  })
})

describe('a mode switch’s choices', () => {
  it('come from the vehicle’s own table without metadata', () => {
    const copter = modeChoices(QUAD)
    expect(copter[5]).toBe('Loiter')
    expect(copter[6]).toBe('RTL')
    const plane = modeChoices(PLANE)
    expect(plane[5]).toBe('FBWA')
    expect(plane[27]).toBe('Glide')
    // Plane starts in Initialising; no switch can select it.
    expect(plane[16]).toBeUndefined()
  })

  it('follow the firmware’s published list, in the app’s spelling', () => {
    // An older Plane that publishes no Glide, and spells QHover in capitals.
    const published = { 0: 'Manual', 5: 'FBWA', 18: 'QHOVER', 30: 'Future' }
    expect(modeChoices(PLANE, published)).toEqual({
      0: 'Manual',
      5: 'FBWA',
      18: 'QHover',
      // A mode newer than the table keeps its published name.
      30: 'Future',
    })
  })

  it('ignore a published list of one, which names a sentinel rather than choices', () => {
    expect(modeChoices(QUAD, { 0: 'Stabilize' })[5]).toBe('Loiter')
  })
})
