import type { Metadata } from 'next'
import { Button } from '@/components/button'
import { Notice } from '@/components/notice'
import { requireHomeowner } from '@/server/auth'
import { db } from '@/server/db'
import { alertStatus, PAUSES, servicesFor } from '@/server/services/homeowners'
import { ALERT_CONSENT } from '@/server/services/joins'
import { pauseAction, resumeAction, stopAction } from '../actions'
import { AlertStatusText } from '../alert-status'
import { ServicesForm, TurnOnForm } from './forms'

export const metadata: Metadata = { title: 'Email preferences' }

export default async function PreferencesPage() {
  const person = await requireHomeowner()
  const status = alertStatus(person)
  return (
    <div className="max-w-2xl">
      <h1 className="py-6 text-2xl sm:text-3xl">Email preferences</h1>
      <Notice><AlertStatusText person={person} /></Notice>

      {status === 'off' ? (
        <section className="mt-10">
          <h2 className="mb-3 text-xl">Turn alerts on</h2>
          <TurnOnForm alertsText={ALERT_CONSENT.text} />
        </section>
      ) : (
        <section className="mt-10">
          <h2 className="text-xl">{status === 'paused' ? 'Resume alerts' : 'Pause alerts'}</h2>
          <p className="mt-2 mb-4">A pause holds back alerts about new crews. Emails about blocks you have joined still come.</p>
          {status === 'paused' ? (
            <form action={resumeAction}><Button type="submit">Resume now</Button></form>
          ) : (
            <form action={pauseAction} className="flex flex-wrap gap-3">
              {Object.entries(PAUSES).map(([days, label]) => <Button key={days} type="submit" name="days" value={days}>Pause for {label}</Button>)}
            </form>
          )}
        </section>
      )}

      <section className="mt-10 border-t border-curb pt-8">
        <ServicesForm current={servicesFor(db, person.id)} />
      </section>

      {status !== 'off' && (
        <section className="mt-10 border-t border-curb pt-8">
          <h2 className="text-xl">Stop all emails</h2>
          <p className="mt-2 mb-4">This ends every BlockSave email, not only alerts. You will also stop getting price drops, confirmation and arrival times for blocks you have joined. Your spots stay booked, and you can check them here.</p>
          <form action={stopAction}><Button type="submit">Stop all emails</Button></form>
        </section>
      )}
    </div>
  )
}
