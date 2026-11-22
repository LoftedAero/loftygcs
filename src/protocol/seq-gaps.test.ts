import { describe, expect, it } from 'vitest'
import { SeqGapCounter } from './seq-gaps'

describe('lost packets from sequence numbers', () => {
  it('counts the frames a jump skips, per sender, across the wrap', () => {
    const c = new SeqGapCounter()
    expect(c.observe(1, 1, 10)).toBe(0) // first frame: nothing to compare
    expect(c.observe(1, 1, 11)).toBe(0)
    expect(c.observe(1, 1, 14)).toBe(2)
    expect(c.observe(1, 1, 254)).toBe(0) // a jump of 239: a restart, not loss
    expect(c.observe(1, 1, 255)).toBe(0)
    expect(c.observe(1, 1, 1)).toBe(1) // 0 lost across the wrap
    // Another component keeps its own numbering.
    expect(c.observe(1, 154, 50)).toBe(0)
    expect(c.observe(1, 154, 51)).toBe(0)
  })

  it('forgets every sender on reset', () => {
    const c = new SeqGapCounter()
    c.observe(1, 1, 10)
    c.reset()
    expect(c.observe(1, 1, 40)).toBe(0)
  })
})
