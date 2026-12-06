export interface FileBlock {
  from: number
  to: number

  count: number
}

export interface FileOutlineItem {
  key: string
  line: number
}

export interface FileStepItem {
  id: string
  kind: string
  line: number
}

export interface FileReference {
  type: 'connection' | 'secret'
  name: string
  line: number
}

const OUTLINE_KEYS = [
  'include',
  'parameters',
  'starts',
  'inputs',
  'steps',
  'outputs',
  'output',
  'notify',
]

const NOT_A_KIND = new Set(['id', 'reads', 'secret', 'connection'])

export interface FileFacts {
  outputs?: FileBlock
  parameters?: FileBlock
  include?: FileBlock & { names: string[] }
  starts?: FileBlock

  secrets: string[]

  outline: FileOutlineItem[]

  steps: FileStepItem[]

  references: FileReference[]

  headerLines: number

  headerKeys: string[]
}

const TOP = /^([a-z_]+):(.*)$/

const indentOf = (line: string) => line.length - line.trimStart().length

export function readFileFacts(text: string): FileFacts {
  const lines = text.split('\n')
  const tops: Array<{ key: string; line: number; rest: string }> = []

  lines.forEach((raw, index) => {
    const found = TOP.exec(raw)

    if (found) tops.push({ key: found[1], line: index + 1, rest: found[2] })
  })

  const block = (key: string): FileBlock | undefined => {
    const at = tops.findIndex((top) => top.key === key)

    if (at < 0) return undefined
    const top = tops[at]
    const next = tops.at(at + 1)
    let to = (next ? next.line : lines.length + 1) - 1

    while (
      to > top.line &&
      (lines[to - 1].trim() === '' || lines[to - 1].trim().startsWith('#'))
    )
      to -= 1

    const body = lines
      .slice(top.line, to)
      .filter((l) => l.trim() !== '' && !l.trim().startsWith('#'))

    const first = body[0]
    const level = first ? indentOf(first) : 0

    const count = first
      ? body.filter((l) => indentOf(l) === level).length
      : top.rest.trim().startsWith('[')
        ? top.rest.split(',').filter((part) => part.trim() !== '').length
        : 0

    return { from: top.line, to, count }
  }

  const include = block('include')
  const includeTop = tops.find((top) => top.key === 'include')

  const names = includeTop
    ? [
        ...(includeTop.rest.match(/[A-Za-z0-9_.-]+/g) ?? []),
        ...lines
          .slice(includeTop.line, include?.to ?? includeTop.line)
          .flatMap((l) => /^\s*-\s*([A-Za-z0-9_.-]+)/.exec(l)?.[1] ?? []),
      ]
    : []

  const seen = new Set<string>()

  for (const line of lines) {
    const name = /^\s*(?:-\s*)?secret:\s*([A-Za-z0-9_]+)/.exec(line)?.[1]

    if (name) seen.add(name)
  }

  const secrets = [...seen]

  const references: FileReference[] = []

  lines.forEach((line, index) => {
    const name = /\bsecret:\s*([A-Za-z0-9_]+)/.exec(line)?.[1]
    const connection = /\bconnection:\s*([A-Za-z0-9_.-]+)/.exec(line)?.[1]

    if (connection)
      references.push({ type: 'connection', name: connection, line: index + 1 })

    if (name) references.push({ type: 'secret', name, line: index + 1 })
  })

  const outline = tops.flatMap((top) =>
    OUTLINE_KEYS.includes(top.key) ? [{ key: top.key, line: top.line }] : [],
  )

  const stepsTop = tops.find((top) => top.key === 'steps')

  const stepsEnd = stepsTop
    ? tops.find((top) => top.line > stepsTop.line)
    : null

  const fileSteps: FileStepItem[] = []

  if (stepsTop) {
    const last = (stepsEnd?.line ?? lines.length + 1) - 1

    for (let at = stepsTop.line; at < last; at += 1) {
      const id = /^\s*-\s*id:\s*([A-Za-z0-9_]+)/.exec(lines[at])?.[1]

      if (!id) continue
      const level = indentOf(lines[at]) + 2
      let kind = ''

      for (let next = at + 1; next < last; next += 1) {
        if (/^\s*-\s*id:/.test(lines[next])) break
        const found = /^\s*([a-z_]+):/.exec(lines[next])

        if (
          found &&
          indentOf(lines[next]) === level &&
          !NOT_A_KIND.has(found[1])
        ) {
          kind = found[1]
          break
        }
      }

      fileSteps.push({ id, kind, line: at + 1 })
    }
  }

  const steps = tops.find((top) => top.key === 'steps')

  return {
    outputs: block('outputs'),
    parameters: block('parameters'),
    include: include ? { ...include, names } : undefined,
    starts: block('starts'),
    secrets,
    outline,
    steps: fileSteps,
    references,
    headerLines: steps ? steps.line - 1 : 0,
    headerKeys: steps
      ? tops.flatMap((top) => (top.line < steps.line ? [top.key] : []))
      : [],
  }
}
