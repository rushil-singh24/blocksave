import { TIME_ZONE } from '@/domain/config'
import { alertStatus, type Homeowner } from '@/server/services/homeowners'

/** The same words on both homeowner pages. */
export function AlertStatusText({ person }: { person: Homeowner }) {
  switch (alertStatus(person)) {
    case 'on':
      return (
        <>
          <strong>Alerts are on.</strong> We will email you when a crew plans a day in your neighborhood.
        </>
      )
    case 'paused':
      return (
        <>
          <strong>
            Alerts are paused until{' '}
            {person.pausedUntil!.toLocaleDateString('en-US', {
              timeZone: TIME_ZONE,
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
            .
          </strong>{' '}
          They start again on their own.
        </>
      )
    case 'resting':
      return (
        <>
          <strong>Alerts are on, but resting.</strong> You have not looked at the last few, so we are holding
          new ones back for now. Open blocks still show on this site.
        </>
      )
    case 'confirming':
      return (
        <>
          <strong>Check your inbox to turn alerts on.</strong> You stopped our emails before, so we sent you a
          link to confirm. Alerts start a few minutes after you open it.
        </>
      )
    case 'off':
      return (
        <>
          <strong>Alerts are off.</strong> We will not email you when a crew is coming, or about blocks you
          join from here.
        </>
      )
  }
}
