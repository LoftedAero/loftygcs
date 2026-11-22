import { describe, expect, it } from 'vitest'
import { linePoints, linkSpeedText, rateText, scaleTop } from './LinkCard'
import {
  LINK_HISTORY_SAMPLES,
  clearLinkHistory,
  recordLinkStats,
  useLinkHistoryStore,
} from '../../stores/link-history-store'

describe('the link card’s figures', () => {
  it('scales to the next 1, 2 or 5 step, at least 10', () => {
    expect(scaleTop(0)).toBe(10)
    expect(scaleTop(11)).toBe(20)
    expect(scaleTop(112)).toBe(200)
    expect(scaleTop(480)).toBe(500)
  })

  it('draws the newest sample at the right edge, the minute filling from the right', () => {
    const pts = linePoints([0, 50, 100], 100).split(' ')
    expect(pts.at(-1)).toBe('300.0,0.0')
    expect(pts[0]).toBe(
      `${((300 * (LINK_HISTORY_SAMPLES - 3)) / (LINK_HISTORY_SAMPLES - 1)).toFixed(1)},100.0`,
    )
  })

  it('says the speed the link carries, and a serial line’s baud', () => {
    expect(rateText(850)).toBe('850 B/s')
    expect(rateText(4210)).toBe('4.2 kB/s')
    expect(linkSpeedText({ received: 1, lost: 0, bytes: 4210 }, 115200)).toBe(
      '4.2 kB/s · 115200 baud',
    )
    expect(linkSpeedText(undefined, null)).toBe('—')
  })
})

describe('the link’s last minute', () => {
  it('keeps a minute of reports, counting corrupt frames as lost', () => {
    clearLinkHistory()
    for (let i = 0; i < 70; i++) {
      recordLinkStats({
        rxCount: i,
        lost: 1,
        rxBytes: 100,
        droppedBytes: 0,
        badFrames: 2,
        heartbeatAgeMs: 0,
        rttMs: null,
      })
    }
    const s = useLinkHistoryStore.getState().samples
    expect(s).toHaveLength(LINK_HISTORY_SAMPLES)
    expect(s.at(-1)).toEqual({ received: 69, lost: 3, bytes: 100 })
  })
})
