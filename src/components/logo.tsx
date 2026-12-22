/** A street-name sign: green blade, white lettering, inset border. */
export function Logo({ tagline = false }: { tagline?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="rounded-sign bg-sign p-[3px]">
        <span className="block rounded-[3px] border-2 border-paper px-2.5 pt-1 pb-0.5 font-sign text-xl leading-none font-extrabold text-paper">
          BlockSave
        </span>
      </span>
      {tagline && <span className="text-sm text-slate">The more neighbors, the more you save.</span>}
    </span>
  )
}
