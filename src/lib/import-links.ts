import { linkIdentifierKey } from './import-mapping'

const CHUNK = 100

const PARALLEL = 6

type ListRecords = (
  resource: string,
  query: string,
) => Promise<Array<{ id: string; identifier: string }>>

/**
 * Finds the records a column of identifiers names (`SMP-2231`, in any case) among the
 * records the person can see. An identifier that names nothing is left out, so the
 * import reports it on its row instead of storing a link that goes nowhere.
 */
export async function lookUpRecordIdentifiers(
  list: ListRecords,
  identifiers: readonly string[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>()

  const chunks = Array.from(
    { length: Math.ceil(identifiers.length / CHUNK) },
    (_, index) => identifiers.slice(index * CHUNK, (index + 1) * CHUNK),
  )

  const lanes = Array.from(
    { length: Math.min(PARALLEL, chunks.length) },
    (_, lane) => chunks.filter((_chunk, index) => index % PARALLEL === lane),
  )

  await Promise.all(
    lanes.map((mine) =>
      mine.reduce<Promise<void>>(
        (previous, chunk) =>
          previous.then(async () => {
            const quoted = chunk
              .map((identifier) => `"${identifier.replaceAll('"', '')}"`)
              .join(',')

            const rows = await list(
              'records',
              `?identifier=in.(${encodeURIComponent(quoted)})&deleted_at=is.null&select=id,identifier`,
            )

            for (const row of rows)
              found.set(linkIdentifierKey(row.identifier), row.id)
          }),
        Promise.resolve(),
      ),
    ),
  )

  return found
}
