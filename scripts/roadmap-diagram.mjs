import { readFileSync } from 'node:fs'

const CAPABILITY_CELLS = 10
const TASK_CELLS = 20
const GAP = '   '

function bar(percent, cells) {
  const filled = Math.round((percent / 100) * cells)

  return '█'.repeat(filled) + '░'.repeat(cells - filled)
}

function toPercent(value, where) {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw new Error(`${where}: percent must be a number from 0 to 100`)

  return Math.round(value)
}

function pad(text, width) {
  return text + ' '.repeat(Math.max(0, width - text.length))
}

function centre(text, width) {
  const left = Math.floor((width - text.length) / 2)

  return ' '.repeat(Math.max(0, left)) + text
}

function capabilityMap({ title, pillars }) {
  if (!Array.isArray(pillars) || pillars.length < 1 || pillars.length > 4)
    throw new Error('pillars must hold one to four pillars')

  const columns = pillars.map((pillar) => {
    const rows = pillar.rows.map((row) => {
      const value = toPercent(row.percent, `${pillar.name}/${row.label}`)

      return `${pad(row.label, 6)} ${bar(value, CAPABILITY_CELLS)} ${String(value).padStart(3)}%`
    })

    return {
      name: pillar.name,
      width: Math.max(pillar.name.length, ...rows.map((row) => row.length)),
      rows,
    }
  })

  const lines = [
    title
      ? centre(
          title,
          columns.reduce((sum, column) => sum + column.width, 0) +
            GAP.length * (columns.length - 1),
        )
      : '',
  ]

  lines.push(
    columns
      .map((column) => pad(centre(column.name, column.width), column.width))
      .join(GAP),
  )

  for (
    let index = 0;
    index < Math.max(...columns.map((column) => column.rows.length));
    index++
  )
    lines.push(
      columns
        .map((column) => pad(column.rows[index] ?? '', column.width))
        .join(GAP),
    )

  return lines.filter((line, index) => index > 0 || line !== '').join('\n')
}

const STATUS = {
  done: { symbol: '█', word: 'DONE' },
  next: { symbol: '▶', word: 'NEXT' },
  planned: { symbol: '░', word: 'PLANNED' },
  blocked: { symbol: '░', word: 'BLOCKED' },
  later: { symbol: '░', word: 'LATER' },
}

function taskLine(task) {
  const id = pad(task.id, 8)
  const title = task.title ?? ''

  if (task.status === 'partial') {
    const value = toPercent(task.percent, task.id)

    return `${id}${bar(value, TASK_CELLS)}  ${String(value).padStart(3)}%  ${title}`
  }

  const status = STATUS[task.status]

  if (!status) throw new Error(`${task.id}: unknown status ${task.status}`)

  const barText =
    task.status === 'next'
      ? status.symbol.repeat(TASK_CELLS)
      : bar(task.status === 'done' ? 100 : 0, TASK_CELLS)

  return `${id}${barText}  ${pad(status.word, 7)} ${title}`.trimEnd()
}

function taskRoadmap({ workstreams }) {
  if (!Array.isArray(workstreams) || workstreams.length === 0)
    throw new Error('workstreams must hold at least one workstream')

  const lines = []

  for (const stream of workstreams) {
    if (lines.length) lines.push('', '')
    lines.push(stream.name, '─'.repeat(60), ...stream.tasks.map(taskLine))
  }

  return lines.join('\n')
}

function main() {
  const file = process.argv[2]

  if (!file)
    throw new Error('usage: node scripts/roadmap-diagram.mjs <roadmap.json>')

  const input = JSON.parse(readFileSync(file, 'utf8'))
  const output = input.pillars ? capabilityMap(input) : taskRoadmap(input)

  process.stdout.write(`${output}\n`)
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
