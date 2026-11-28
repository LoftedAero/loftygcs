import { describe, expect, it } from 'vitest'
import { linePoints, linkSpeedText, radioRows, rateText, scaleTop } from './LinkCard'
import { lastHeardTone, percentText, qualityTone, summarize, unframedTrouble } from './link-figures'
import {
  LINK_HISTORY_SAMPLES,
  clearLinkHistory,
  recordLinkStats,
  useLinkHistoryStore,
  type LinkSample,
} from '../../stores/link-history-store'

const sample = (over: Partial<LinkSample> = {}): LinkSample => ({
  received: 100,
  lost: 0,
  bytes: 4000,
  unframed: 0,
  heartbeatAgeMs: 300,
  rttMs: null,
  radio: null,
  settling: false,
  ...over,
})

describe('the link card’s figures', () => {
  it('scales to the next 1, 2 or 5 step, at least 10', () => {
    expect(scaleTop(0)).toBe(10)
    expect(scaleTop(11)).toBe(20)
    expect(scaleTop(112)).toBe(200)
    expect(scaleTop(480)).toBe(500)
  })

  it('draws the newest sample at the right edge, the window filling from the right', () => {
    const pts = linePoints([0, 50, 100], 100, 60).split(' ')
    expect(pts.at(-1)).toBe('300.0,0.0')
    expect(pts[0]).toBe(`${((300 * 57) / 59).toFixed(1)},100.0`)
  })

  it('thins a long window to the box’s width, keeping each bucket’s worst second', () => {
    const lost = new Array<number>(900).fill(0)
    lost[451] = 40
    const pts = linePoints(lost, 100, 900).split(' ')
    expect(pts).toHaveLength(300)
    expect(pts.at(-1)?.startsWith('300.0,')).toBe(true)
    expect(pts.filter((p) => p.endsWith(',60.0'))).toHaveLength(1)
    const received = new Array<number>(900).fill(100)
    received[451] = 40
    expect(
      linePoints(received, 100, 900, 'min')
        .split(' ')
        .filter((p) => p.endsWith(',60.0')),
    ).toHaveLength(1)
  })

  it('says the speed the link carries, and a serial line’s baud', () => {
    expect(rateText(850)).toBe('850 B/s')
    expect(rateText(4210)).toBe('4.2 kB/s')
    expect(linkSpeedText(sample({ bytes: 4210 }), 115200)).toBe('4.2 kB/s · 115200 baud')
    expect(linkSpeedText(undefined, null)).toBe('—')
  })

  it('rates the link by packets received out of those sent', () => {
    const s = summarize([sample({ received: 95, lost: 5 }), sample({ received: 100 })])
    expect(s.quality).toBeCloseTo(195 / 200)
    expect(percentText(s.quality)).toBe('97.5%')
    expect(qualityTone(s.quality)).toBe('warn')
    expect(qualityTone(0.85)).toBe('bad')
    expect(qualityTone(1)).toBeUndefined()
    expect(percentText(summarize([]).quality)).toBe('—')
  })

  it('finds the worst of the window, ignoring the time before the first heartbeat', () => {
    const s = summarize([
      sample({ received: 0, heartbeatAgeMs: -1 }),
      sample({ received: 14, heartbeatAgeMs: 400, settling: true }),
      sample({ received: 80, lost: 3, heartbeatAgeMs: 900 }),
      sample({ received: 110, lost: 1, heartbeatAgeMs: 2100 }),
    ])
    expect(s.lowest).toBe(80)
    expect(s.lost).toBe(4)
    expect(s.longestGapMs).toBe(2100)
  })

  it('warns halfway to link-lost and turns bad at it', () => {
    expect(lastHeardTone(-1, 3000)).toBeUndefined()
    expect(lastHeardTone(900, 3000)).toBeUndefined()
    expect(lastHeardTone(1500, 3000)).toBe('warn')
    expect(lastHeardTone(3000, 3000)).toBe('bad')
  })

  it('flags unframed bytes beyond a stray glitch', () => {
    expect(unframedTrouble([sample({ unframed: 20 })])).toBe(false)
    expect(unframedTrouble(new Array(10).fill(sample({ unframed: 30 })))).toBe(false)
    expect(unframedTrouble(new Array(10).fill(sample({ bytes: 500, unframed: 300 })))).toBe(true)
  })

  it('shows a telemetry radio’s both ends', () => {
    const rows = radioRows({
      rssi: 180,
      remrssi: 170,
      noise: 60,
      remnoise: 70,
      txbuf: 95,
      rxerrors: 2,
      fixed: 1,
    })
    expect(Object.fromEntries(rows.map(([l, v]) => [l, v]))).toEqual({
      'Radio signal': '180 / 170',
      'Fade margin': '120 / 100',
      'Radio buffer': '95%',
      'Radio errors': '2 · 1 fixed',
    })
  })
})

describe('the link’s history', () => {
  it('keeps fifteen minutes of reports, counting corrupt frames as lost', () => {
    clearLinkHistory()
    for (let i = 0; i < LINK_HISTORY_SAMPLES + 10; i++) {
      recordLinkStats({
        rxCount: i,
        lost: 1,
        rxBytes: 100,
        droppedBytes: 7,
        badFrames: 2,
        heartbeatAgeMs: 0,
        rttMs: 12,
        radio: null,
      })
    }
    const s = useLinkHistoryStore.getState().samples
    expect(s).toHaveLength(15 * 60)
    expect(s.at(-1)).toEqual({
      received: LINK_HISTORY_SAMPLES + 9,
      lost: 3,
      bytes: 100,
      unframed: 7,
      heartbeatAgeMs: 0,
      rttMs: 12,
      radio: null,
      settling: false,
    })
  })

  it('takes the first reports after the vehicle is heard as the connection starting', () => {
    clearLinkHistory()
    for (const age of [-1, -1, 300, 300, 300, 300]) {
      recordLinkStats({
        rxCount: 10,
        lost: 0,
        rxBytes: 100,
        droppedBytes: 0,
        badFrames: 0,
        heartbeatAgeMs: age,
        rttMs: null,
        radio: null,
      })
    }
    expect(useLinkHistoryStore.getState().samples.map((s) => s.settling)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ])
  })
})
