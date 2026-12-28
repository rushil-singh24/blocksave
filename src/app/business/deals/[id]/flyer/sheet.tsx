import type { CSSProperties } from 'react'
import { money } from '@/components/format'
import { House } from '@/components/street-strip'
import type { PriceLevel } from '@/domain/pricing'
import css from './flyer.module.css'
import { QrCode } from './qr'

export interface FlyerFacts {
  areaLabel: string
  business: string
  service: string
  date: string
  window: string
  joinBy: string
  minHomes: number
  prices: PriceLevel[]
  url: string
}

/** Largest size, in inches, at which `text` stays on one line. Long names wrap instead of shrinking below `least`. */
const fit = (text: string, width: number, most: number, least: number) => Math.max(least, Math.min(most, width / (text.length * 0.56)))
const inches = (n: number) => ({ '--size': n.toFixed(3) }) as CSSProperties

/** The price table as a street. Paper cannot update, so every house is open and no join count is printed. */
function PriceStreet({ prices, minHomes, width, everyPrice }: { prices: PriceLevel[]; minHomes: number; width: number; everyPrice: boolean }) {
  const best = prices.find((p) => p.priceCents === prices.at(-1)!.priceCents)!
  const spot = width / prices.length
  const longest = Math.max(...prices.map((p) => money(p.priceCents).length))
  const labelSize = Math.min(0.24, spot / (longest * 0.62))
  // The end plates stand over the first and last house, so a long price must shrink to stay on the road.
  const plateSize = Math.min(everyPrice ? 0.32 : 0.22, (spot + 0.16) / (longest * 0.6))
  const at = (homes: number) => ({ left: `${((homes - 0.5) / prices.length) * 100}%` })
  const plates = best.homes === 1 ? [best] : [prices[0]!, best]
  return (
    <div className={css.street}>
      <div className={css.plates} style={inches(plateSize)}>
        {plates.map((p) => <span key={p.homes} style={at(p.homes)}><b>{money(p.priceCents)}</b></span>)}
      </div>
      <div className={css.houses}>{prices.map((p) => <span key={p.homes}><House shape={p.homes - 1} joined={false} /></span>)}</div>
      <div className={css.road}><i /></div>
      {everyPrice && (
        <div className={css.levels} style={inches(labelSize)}>
          {prices.map((p, i) => <span key={p.homes}>{i === 0 || p.priceCents < prices[i - 1]!.priceCents ? money(p.priceCents) : ''}</span>)}
        </div>
      )}
      <p className={css.minimum}>{everyPrice && 'Everyone pays the same price. '}The crew comes if at least {minHomes} homes join.</p>
    </div>
  )
}

function Panel({ facts, format, isCopy }: { facts: FlyerFacts; format: 'letter' | 'hanger'; isCopy?: boolean }) {
  const { prices, minHomes } = facts
  const isLetter = format === 'letter'
  const [street = '', ...rest] = facts.areaLabel.split(', ')
  const first = prices[0]!, last = prices.at(-1)!
  const best = prices.find((p) => p.priceCents === last.priceCents)!
  const falls = best.homes > 1
  const shortUrl = facts.url.replace(/^https?:\/\//, '')

  return (
    <article aria-hidden={isCopy} className={`${css.panel} ${isLetter ? css.letter : css.hanger}`}>
      {!isLetter && <div className={css.hole}><span>Cut out</span></div>}
      <header>
        <p className={css.lead}>A crew is coming to</p>
        <h2 className={css.sign}>
          <span>
            <strong style={inches(isLetter ? fit(street, 6.9, 1, 0.44) : fit(street, 3.1, 0.6, 0.34))}>{street}</strong>
            {rest.length > 0 && <small>{rest.join(', ')}</small>}
          </span>
        </h2>
        <p className={css.date} style={inches(isLetter ? fit(facts.date, 7.5, 0.66, 0.4) : fit(facts.date, 3.55, 0.36, 0.26))}>{facts.date}</p>
        <p className={css.who}>{facts.service} by <b>{facts.business}</b>, arriving {facts.window}</p>
      </header>

      <section>
        <h3 className={css.offer}>
          {falls ? <><span>Starts at {money(first.priceCents)}.</span> <span>Drops to {money(best.priceCents)} with {best.homes} homes.</span></> : <>{money(first.priceCents)} for each home.</>}
        </h3>
        <PriceStreet prices={prices} minHomes={minHomes} width={isLetter ? 7.1 : 3.19} everyPrice={isLetter} />
      </section>

      <section className={css.join}>
        <div className={css.code}>
          <QrCode text={facts.url} label={`QR code for ${facts.url}`} />
          <p style={inches(Math.min(isLetter ? 0.17 : 0.14, (isLetter ? 2.8 : 3.5) / (shortUrl.length * 0.58)))}>{shortUrl}</p>
        </div>
        <div className={css.how}>
          <h3>Scan to join the block</h3>
          <p className={css.by}>Join by <b>{facts.joinBy}</b></p>
          <p>No payment to join. You pay the crew after the work is done. If fewer than {minHomes} homes join, the day is off and nobody is charged.</p>
          {isLetter && <p>Homes on nearby streets can join too.</p>}
        </div>
      </section>

      <footer><span className={css.brand}><span>BlockSave</span></span><span>{falls ? 'The more neighbors, the more you save.' : 'One crew, one trip, one street.'}</span></footer>
    </article>
  )
}

/** One US Letter page. On screen it is the same page, scaled to the space it has. */
export function FlyerSheet({ facts, format }: { facts: FlyerFacts; format: 'letter' | 'hanger' }) {
  return (
    <div className={css.frame} data-print-sheet>
      {/* Lives with the sheet, so other screens keep their normal print margins. */}
      <style>{'@page { size: 8.5in 11in; margin: 0 }'}</style>
      <div className={css.sheet}>
        <Panel facts={facts} format={format} />
        {format === 'hanger' && <><div className={css.cut} /><Panel facts={facts} format={format} isCopy /></>}
      </div>
    </div>
  )
}
