import { money, rangeLabel } from '@/components/format'
import type { OfferRow } from '@/domain/offer'

/** Every price range in words, for anyone who would rather read than look at the street. */
export function PriceList({ rows }: { rows: OfferRow[] }) {
  return (
    <table className="w-full text-left tabular-nums">
      <caption className="mb-2 text-left font-sign text-xl font-extrabold">What each home pays</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Homes on the block</th>
          <th scope="col">What it takes</th>
          <th scope="col">Price for each home</th>
        </tr>
      </thead>
      <tbody className="border-t-2 border-asphalt">
        {rows.map((r) => (
          <tr
            key={r.from}
            aria-current={r.isNow ? 'true' : undefined}
            className={`border-b border-curb ${r.isNow ? 'bg-paper font-bold' : ''}`}
          >
            <th scope="row" className="py-2 pr-3 pl-2 font-[inherit] whitespace-nowrap">
              {rangeLabel(r)}
            </th>
            <td className={`py-2 pr-3 text-sm ${r.isNow ? '' : 'text-slate'}`}>{r.note}</td>
            <td className="py-2 pr-2 text-right font-sign text-lg font-extrabold">{money(r.priceCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
