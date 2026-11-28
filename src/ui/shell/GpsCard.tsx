import type { GpsIdentity } from '../../protocol/gps-banner'
import type { GpsDetail } from '../../protocol/types'
import { SENSOR_BITS } from '../../protocol/sensors'
import { useParamStore } from '../../stores/param-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useVehicleStore } from '../../stores/vehicle-store'
import { distanceLabel, formatDistance, formatSpeed, speedLabel } from '../../units'
import { gpsKind, gpsUsable } from '../tabs/flight/hud-draw'
import {
  constellationsText,
  dopText,
  dopTone,
  gpsParam,
  gpsParamName,
  hasSecond,
  receiverFigure,
  switchingText,
  updateRateText,
  versionText,
  type Tone,
} from './gps-figures'

// The GPS in detail, opened from its reading on the app bar: which receiver
// each one is, its fix and precision, and how it is set up. ArduPilot sends
// GPS_RAW_INT only while GPS1_TYPE is set, so with it at None the card says
// so rather than showing an empty fix.

function Row(props: { label: string; value: string; tone?: Tone | undefined; title?: string }) {
  return (
    <div className="bar-pop__row" title={props.title}>
      <dt>{props.label}</dt>
      <dd className={props.tone ? `gps-card__val--${props.tone}` : undefined}>{props.value}</dd>
    </div>
  )
}

export default function GpsCard() {
  const receivers = useVehicleStore((s) => s.gpsReceivers)
  const ids = useVehicleStore((s) => s.gpsIds)
  const present = useVehicleStore((s) => s.sensorsPresent)
  const health = useVehicleStore((s) => s.sensorsHealth)
  const entries = useParamStore((s) => s.entries)

  const type1 = gpsParam(entries, 1, 'TYPE')
  const second = hasSecond(gpsParam(entries, 2, 'TYPE'), receivers[2] !== undefined, ids[2])
  const using = second
    ? switchingText(entries.get('GPS_AUTO_SWITCH')?.value, entries.get('GPS_PRIMARY')?.value)
    : null
  const reportsGps = (present & SENSOR_BITS.gps) !== 0
  const unhealthy = reportsGps && (health & SENSOR_BITS.gps) === 0

  return (
    <div className="gps-card">
      {type1 === 0 && !receivers[1] ? (
        <p className="la-hint gps-card__hint">
          {gpsParamName(entries, 1, 'TYPE')} is None, so the vehicle sends no GPS data
        </p>
      ) : (
        unhealthy && <p className="la-hint gps-card__hint">The vehicle reports its GPS unhealthy</p>
      )}
      <Receiver n={1} report={receivers[1]} id={ids[1]} />
      {second && <Receiver n={2} report={receivers[2]} id={ids[2]} />}
      {using && (
        <dl className="bar-pop__rows gps-card__rows">
          <Row label="Navigates on" value={using} title="GPS_AUTO_SWITCH" />
        </dl>
      )}
    </div>
  )
}

function Receiver({
  n,
  report,
  id,
}: {
  n: number
  report: GpsDetail | undefined
  id: GpsIdentity | undefined
}) {
  const entries = useParamStore((s) => s.entries)
  const units = usePreferencesStore((s) => s.units)
  const typeParam = gpsParamName(entries, n, 'TYPE')
  const receiver = receiverFigure(
    n,
    gpsParam(entries, n, 'TYPE'),
    id,
    gpsParam(entries, n, 'CAN_NODEID'),
    typeParam,
    report !== undefined,
  )
  const version = versionText(id)
  const rate = updateRateText(gpsParam(entries, n, 'RATE_MS'))
  const constellations = constellationsText(gpsParam(entries, n, 'GNSS_MODE'))
  const acc = (m: number | null) =>
    m === null ? '—' : formatDistance(m, units.distance, units.distance === 'ft' ? 1 : 2)
  const located = report && gpsUsable(report.fix)

  return (
    <section className="gps-card__receiver" aria-label={`GPS ${n}`}>
      <h3 className="gps-card__title">GPS {n}</h3>
      <dl className="bar-pop__rows gps-card__rows">
        <Row label="Receiver" {...receiver} />
        {version && <Row label="Version" value={version} title={id?.hw ? `HW ${id.hw}` : ''} />}
        {report && (
          <>
            <Row
              label="Fix"
              value={gpsKind(report.fix)}
              tone={gpsUsable(report.fix) ? undefined : 'warn'}
            />
            <Row label="Satellites" value={report.sats > 0 ? String(report.sats) : '—'} />
            <Row
              label="HDOP / VDOP"
              value={dopText(report.hdop, report.vdop)}
              tone={dopTone(report.hdop)}
            />
            {(report.hAccM !== null || report.vAccM !== null) && (
              <Row
                label="Accuracy H / V"
                value={`${acc(report.hAccM)} / ${acc(report.vAccM)} ${distanceLabel(units.distance)}`}
                title="Horizontal and vertical, one sigma"
              />
            )}
            {report.velAccMs !== null && (
              <Row
                label="Speed accuracy"
                value={`${formatSpeed(report.velAccMs, units.speed, 2)} ${speedLabel(units.speed)}`}
                title="One sigma"
              />
            )}
            {report.yawDeg !== null && (
              <Row
                label="GPS heading"
                value={`${report.yawDeg.toFixed(1)}°`}
                title="From a moving-baseline or dual-antenna receiver"
              />
            )}
            {report.rtkSats !== null && (
              <Row
                label="RTK"
                value={`${report.rtkSats} sats · ${((report.rtkAgeMs ?? 0) / 1000).toFixed(1)} s old`}
                title="Correction satellites and the age of the last correction"
              />
            )}
            {located && (
              <>
                <Row
                  label="Position"
                  value={`${report.latDeg.toFixed(7)}, ${report.lonDeg.toFixed(7)}`}
                />
                <Row
                  label="Altitude"
                  value={`${formatDistance(report.altMslM, units.distance)} ${distanceLabel(units.distance)} AMSL`}
                />
              </>
            )}
          </>
        )}
        {rate && (
          <Row label="Update rate" value={rate} title={gpsParamName(entries, n, 'RATE_MS')} />
        )}
        {constellations && (
          <Row
            label="Constellations"
            value={constellations}
            title={gpsParamName(entries, n, 'GNSS_MODE')}
          />
        )}
      </dl>
    </section>
  )
}
