'use client'

import { useId, useState, type ReactNode } from 'react'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { priceRanges, priceTable } from '@/domain/pricing'
import { OTHER_FOR_HOMEOWNERS, SERVICES } from '@/domain/services'
import { Field, inputClass } from './field'
import { money, rangeLabel } from './format'
import { SERVICE_GROUPS } from './service-groups'
import { StreetStrip } from './street-strip'

export type ShopValues = Record<
  | 'shopName'
  | 'service'
  | 'customService'
  | 'setupMinutesSaved'
  | 'basePrice'
  | 'lowestPrice'
  | 'minutesPerJob'
  | 'crewCostPerHour'
  | 'homesPerDay'
  | 'address'
  | 'zip'
  | 'radiusMiles',
  string
>
export type FieldErrors = Partial<Record<string, string[]>>

/** A typical trip, so the numbers show an effect before any neighborhood is known. */
const EXAMPLE = { roundTripMinutes: 50, hopMinutes: 3 }
const SAMPLE = { minutesPerJob: 40, basePrice: 180, lowestPrice: 110, crewCostPerHour: 120, homesPerDay: 6 }

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 border-t-2 border-asphalt pt-5">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  )
}

function PricePreview({ values }: { values: ShopValues }) {
  const typed = (key: keyof typeof SAMPLE) =>
    /^\d+$/.test(values[key].trim()) && Number(values[key]) > 0 ? Number(values[key]) : null
  const hasSample = (Object.keys(SAMPLE) as (keyof typeof SAMPLE)[]).some((key) => typed(key) === null)
  const base = typed('basePrice') ?? SAMPLE.basePrice
  // A sample lowest price must not end up above the price the owner has just typed.
  const lowest = Math.min(
    typed('lowestPrice') ?? Math.round((base * SAMPLE.lowestPrice) / SAMPLE.basePrice),
    base,
  )
  const spots = Math.min(12, Math.max(3, typed('homesPerDay') ?? SAMPLE.homesPerDay))
  const prices = priceTable(spots, {
    ...EXAMPLE,
    basePriceCents: base * 100,
    lowestPriceCents: lowest * 100,
    crewCostPerHourCents: (typed('crewCostPerHour') ?? SAMPLE.crewCostPerHour) * 100,
    customerShare: DEFAULT_CUSTOMER_SHARE,
    minutesPerJob: typed('minutesPerJob') ?? SAMPLE.minutesPerJob,
    setupMinutesSaved: /^\d+$/.test(values.setupMinutesSaved.trim())
      ? Math.min(60, Number(values.setupMinutesSaved))
      : 0,
  })
  const last = priceRanges(prices).at(-1)!
  return (
    <div>
      <h3 className="text-lg">
        Example: a neighborhood {EXAMPLE.roundTripMinutes / 2} minutes from your shop
      </h3>
      <p className="mt-1 mb-2 text-sm text-slate">
        {hasSample ? 'Drawn with sample numbers until you enter yours.' : 'Drawn with your numbers.'}
      </p>
      <StreetStrip prices={prices} homesJoined={3} />
      <p className="mt-3">
        One home pays {money(base * 100)}.{' '}
        {last.priceCents < base * 100
          ? `With ${rangeLabel(last)}, each pays ${money(last.priceCents)}${last.priceCents === lowest * 100 ? ', your lowest price' : ''}.`
          : 'With these numbers the price does not drop as neighbors join.'}
      </p>
    </div>
  )
}

/** Shared by setup and settings. Inputs are controlled, so typed values survive an error. */
export function ShopFields({ initial, errors }: { initial: ShopValues; errors: FieldErrors }) {
  const [values, setValues] = useState(initial)
  const serviceId = useId()
  const set = (key: keyof ShopValues, value: string) => setValues((v) => ({ ...v, [key]: value }))
  const bind = (key: keyof ShopValues) => ({
    name: key,
    value: values[key],
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
    error: errors[key]?.[0],
    required: true,
  })
  const number = { inputMode: 'numeric', autoComplete: 'off' } as const

  return (
    <>
      <FormSection title="Your business">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Business name"
            autoComplete="organization"
            hint="Homeowners see this on your blocks."
            {...bind('shopName')}
          />
          <div>
            <label htmlFor={serviceId} className="mb-1 block font-semibold">
              Service
            </label>
            {/* The browser resets a select after each submit. A new key draws it again with the choice kept. */}
            <select
              key={JSON.stringify(errors)}
              id={serviceId}
              name="service"
              required
              defaultValue={values.service}
              onChange={(e) => set('service', e.target.value)}
              className={inputClass}
              aria-invalid={errors.service ? true : undefined}
              aria-describedby={`${serviceId}-note`}
            >
              <option value="" disabled>
                Choose one
              </option>
              {SERVICE_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.services.map((key) => (
                    <option key={key} value={key}>
                      {SERVICES[key]}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value="other">Other (type your own)</option>
            </select>
            <p
              id={`${serviceId}-note`}
              className={`mt-1 text-sm ${errors.service ? 'text-stop' : 'text-slate'}`}
            >
              {(errors.service?.[0] ?? values.service === 'other')
                ? 'Type it in the next box.'
                : 'Only people who want this service get your alerts.'}
            </p>
          </div>
          {values.service === 'other' && (
            <Field
              label="What is your service?"
              autoComplete="off"
              maxLength={40}
              hint={`Homeowners see this name. People who chose “${OTHER_FOR_HOMEOWNERS}” get your alerts.`}
              {...bind('customService')}
            />
          )}
        </div>
      </FormSection>

      <FormSection title="Your prices and pace">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Usual price per home ($)"
            hint="What one home pays if no neighbors join."
            {...number}
            {...bind('basePrice')}
          />
          <Field
            label="Lowest price you would accept ($)"
            hint="Prices never drop below this."
            {...number}
            {...bind('lowestPrice')}
          />
          <Field
            label="Crew cost per hour ($)"
            hint="Wages, truck and fuel. Every minute saved is worth this much."
            {...number}
            {...bind('crewCostPerHour')}
          />
          <Field
            label="Minutes per job"
            hint="How long the work takes at one home."
            {...number}
            {...bind('minutesPerJob')}
          />
          <Field
            label="Minutes saved when jobs are close together"
            hint="For example, setting up or unloading once instead of at every home. It lowers prices along with driving. Enter 0 if nothing is saved."
            {...number}
            {...bind('setupMinutesSaved')}
          />
          <Field
            label="Homes per day"
            hint="The most homes we plan for in one trip, from 3 to 12. More homes can mean a lower price."
            {...number}
            {...bind('homesPerDay')}
          />
        </div>
        <PricePreview values={values} />
      </FormSection>

      <FormSection title="Where you work">
        <Field
          label="Shop address"
          autoComplete="street-address"
          hint="With city and ZIP. We measure drive time from here, and longer drives leave more to save. Homeowners do not see it."
          {...bind('address')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="ZIP you want to work in"
            maxLength={5}
            hint="If your area is new to BlockSave, we look for neighborhoods around this ZIP."
            {...number}
            {...bind('zip')}
          />
          <Field
            label="Travel radius (miles)"
            hint="Neighborhoods farther from your shop are left out of your ranking."
            {...number}
            {...bind('radiusMiles')}
          />
        </div>
      </FormSection>
    </>
  )
}
