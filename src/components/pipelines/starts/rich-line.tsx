export function RichLine({ text }: { text: string }) {
  const seen = new Map<string, number>()

  const parts = text.split(/(<b>.*?<\/b>)/).map((part) => {
    const count = seen.get(part) ?? 0
    seen.set(part, count + 1)

    return { key: count === 0 ? part : `${part}#${count}`, part }
  })

  return (
    <>
      {parts.map(({ key, part }) =>
        part.startsWith('<b>') ? (
          <b key={key} className="font-semibold">
            {part.slice(3, -4)}
          </b>
        ) : (
          part
        ),
      )}
    </>
  )
}
