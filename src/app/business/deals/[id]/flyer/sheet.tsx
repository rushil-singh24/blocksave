import type { CSSProperties } from 'react'
import { money, rangeLabel } from '@/components/format'
import { columnTemplate, houseCenter, streetColumns } from '@/components/street-columns'
import { House } from '@/components/street-strip'
import { minimumWords } from '@/domain/offer'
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
  /** A home the business booked itself. It takes the first place on the street. */
  hasCustomer: boolean
  prices: PriceLevel[]
  url: string
}

/** Largest size, in inches, at which `text` stays on one line. Long names wrap instead of shrinking below `least`. */
const fit = (text: string, width: number, most: number, least: number) =>
  Math.max(least, Math.min(most, width / (text.length * 0.56)))
const inches = (n: number) => ({ '--size': n.toFixed(3) }) as CSSProperties

/** What the first person to scan would pay, and the lowest price with the fewest homes it takes. */
function endsOf({ prices, hasCustomer }: Pick<FlyerFacts, 'prices' | 'hasCustomer'>) {
  const best = prices.find((p) => p.priceCents === prices.at(-1)!.priceCents)!
  const first = prices[hasCustomer ? 1 : 0] ?? best
  return { first, best, falls: best.priceCents < first.priceCents }
}

/** The price table as a street. Paper cannot update, so only a home the business booked itself is filled in. */
function PriceStreet({ facts, width, isLetter }: { facts: FlyerFacts; width: number; isLetter: boolean }) {
  const { prices, minHomes, hasCustomer } = facts
  const { first, best, falls } = endsOf(facts)
  const columns = streetColumns(prices)
  const grid = { gridTemplateColumns: columnTemplate(columns) }
  const longest = Math.max(...columns.map((c) => money(c.priceCents).length))
  const narrowest = width * Math.min(...columns.map((c) => c.share))
  const priceSize = Math.min(isLetter ? 0.27 : 0.17, narrowest / (longest * 0.68))
  // The end plates stand near the edges, so a long price must shrink to stay on the road.
  const plateSize = Math.min(isLetter ? 0.32 : 0.22, (narrowest + 0.16) / (longest * 0.6))
  return (
    <div className={css.street}>
      <div className={css.plates} style={inches(plateSize)}>
        {(falls ? [first, best] : [first]).map((p) => (
          <span key={p.homes} style={{ left: `${houseCenter(columns, p.homes) * 100}%` }}>
            <b>{money(p.priceCents)}</b>
          </span>
        ))}
      </div>
      <div className={css.houses} style={grid}>
        {columns.map((c) => (
          <span key={c.from}>
            {c.homes.map((home) => (
              <i key={home}>
                <span
                  style={{
                    width: `min(100%, calc(var(--in) * ${((width * 0.86) / prices.length).toFixed(3)}))`,
                  }}
                >
                  <House shape={home - 1} joined={hasCustomer && home === 1} />
                </span>
              </i>
            ))}
          </span>
        ))}
      </div>
      <div className={css.road}>
        <i />
      </div>
      <div className={css.levels} style={{ ...grid, ...inches(priceSize) }}>
        {columns.map((c) => {
          const [, from, rest] = /^(.*) (homes?)$/.exec(rangeLabel(c))!
          return (
            <span key={c.from}>
              <small>
                {from} <span>{rest}</span>
              </small>
              {money(c.priceCents)}
            </span>
          )
        })}
      </div>
      <p className={css.minimum}>
        {hasCustomer ? '1 home nearby is already booked. ' : isLetter && 'Everyone pays the same price. '}
        {minimumWords(minHomes, hasCustomer)}
      </p>
    </div>
  )
}

function Panel({
  facts,
  format,
  isCopy,
}: {
  facts: FlyerFacts
  format: 'letter' | 'hanger'
  isCopy?: boolean
}) {
  const isLetter = format === 'letter'
  const [street = '', ...rest] = facts.areaLabel.split(', ')
  const { first, best, falls } = endsOf(facts)
  // One line on the full page and two on the hanger, so a long business name cannot push the rest off the paper.
  const who = `${facts.service} by ${facts.business}, arriving ${facts.window}`
  const shortUrl = facts.url.replace(/^https?:\/\//, '')

  return (
    <article aria-hidden={isCopy} className={`${css.panel} ${isLetter ? css.letter : css.hanger}`}>
      {!isLetter && (
        <div className={css.hole}>
          <span>Cut out</span>
        </div>
      )}
      <header>
        <p className={css.lead}>A crew is coming to</p>
        <h2 className={css.sign}>
          <span>
            <strong style={inches(isLetter ? fit(street, 6.9, 0.85, 0.44) : fit(street, 3.1, 0.6, 0.34))}>
              {street}
            </strong>
            {rest.length > 0 && <small>{rest.join(', ')}</small>}
          </span>
        </h2>
        <p
          className={css.date}
          style={inches(isLetter ? fit(facts.date, 7.5, 0.66, 0.4) : fit(facts.date, 3.55, 0.36, 0.26))}
        >
          {facts.date}
        </p>
        <p
          className={css.who}
          style={inches(isLetter ? fit(who, 7.8, 0.23, 0.15) : fit(who, 7, 0.155, 0.12))}
        >
          {facts.service} by <b>{facts.business}</b>, arriving {facts.window}
        </p>
      </header>

      <section>
        <h3 className={css.offer}>
          {falls ? (
            <>
              <span>
                {facts.hasCustomer
                  ? `Pay ${money(first.priceCents)} or less.`
                  : `Starts at ${money(first.priceCents)}.`}
              </span>{' '}
              <span>
                Drops to {money(best.priceCents)} with {best.homes} homes.
              </span>
            </>
          ) : (
            <>{money(first.priceCents)} for each home.</>
          )}
        </h3>
        <PriceStreet facts={facts} width={isLetter ? 7.1 : 3.19} isLetter={isLetter} />
      </section>

      <section className={css.join}>
        <div className={css.code}>
          <QrCode text={facts.url} label={`QR code for ${facts.url}`} />
          <p
            style={inches(
              Math.min(isLetter ? 0.17 : 0.14, (isLetter ? 2.6 : 3.5) / (shortUrl.length * 0.58)),
            )}
          >
            {shortUrl}
          </p>
        </div>
        <div className={css.how}>
          <h3>Scan to join the block</h3>
          <p className={css.by}>
            Join by <b>{facts.joinBy}</b>
          </p>
          <p>
            Joining is free, and you can leave before the deadline. You pay the business only after the work
            is done.
          </p>
          {isLetter && <p>Homes on nearby streets can join too.</p>}
        </div>
      </section>

      <footer>
        <span className={css.brand}>
          <span>BlockSave</span>
        </span>
        <span>{falls ? 'The more neighbors, the more you save.' : 'One crew, one trip, one street.'}</span>
      </footer>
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
        {format === 'hanger' && (
          <>
            <div className={css.cut} />
            <Panel facts={facts} format={format} isCopy />
          </>
        )}
      </div>
    </div>
  )
}
