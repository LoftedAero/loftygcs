import { beforeEach, describe, expect, it } from 'vitest'
import { useParamStore } from './param-store'

const source = (vehicle: string) => ({ vehicle, release: null, origin: 'saved', at: null }) as const

describe('metadata across connections', () => {
  beforeEach(() => {
    useParamStore.setState({ metadata: {}, metadataSource: null })
  })

  it('is dropped when another type of vehicle connects', () => {
    const s = useParamStore.getState()
    s.setMetadata({ FLTMODE1: { values: { 5: 'FBWA' } } }, source('Plane'))
    s.keepMetadataFor('Copter')
    expect(useParamStore.getState().metadata).toEqual({})
    expect(useParamStore.getState().metadataSource).toBeNull()
  })

  it('stays for the same type of vehicle, and after a disconnect', () => {
    const s = useParamStore.getState()
    s.setMetadata({ FLTMODE1: { values: { 5: 'FBWA' } } }, source('Plane'))
    s.reset()
    s.keepMetadataFor('Plane')
    expect(useParamStore.getState().metadata.FLTMODE1?.values?.[5]).toBe('FBWA')
  })
})
