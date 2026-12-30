/** A street-name sign: green blade, white lettering, inset border. */
export function Logo() {
  return (
    <span className="inline-block rounded-sign bg-sign p-[3px]">
      <span className="block rounded-[3px] border-2 border-paper px-2.5 pt-1 pb-0.5 font-sign text-xl leading-none font-extrabold text-paper">
        BlockSave
      </span>
    </span>
  )
}
