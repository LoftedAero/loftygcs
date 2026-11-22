// Packets lost on the way, from MAVLink's sequence numbers. Every sender
// (system and component) numbers its frames 0-255 and wraps, so a jump past
// the next number is that many frames that never arrived. Frames that arrive
// corrupt are counted by the framer instead; these never arrived at all.
//
// Environment-agnostic.

/**
 * A jump this large or more is not taken as loss: a sender that restarts its
 * numbering, or a frame delivered out of order, looks like a jump of nearly a
 * whole cycle.
 */
const MAX_GAP = 128

export class SeqGapCounter {
  private last = new Map<number, number>()

  /** Takes a frame's sender and sequence; answers how many frames from that sender were lost before it. */
  observe(sysid: number, compid: number, seq: number): number {
    const key = (sysid << 8) | compid
    const prev = this.last.get(key)
    this.last.set(key, seq & 0xff)
    if (prev === undefined) return 0
    const gap = (seq - prev - 1) & 0xff
    return gap < MAX_GAP ? gap : 0
  }

  reset(): void {
    this.last.clear()
  }
}
