/** A button's words, cut to the verb on a phone, where the page around it
 *  already says what it acts on. Give the button the full words as its name. */
export function ShortOnPhone({ short, full }: { short: string; full: string }) {
  return (
    <>
      <span className="max-md:hidden">{full}</span>
      <span className="md:hidden">{short}</span>
    </>
  )
}
