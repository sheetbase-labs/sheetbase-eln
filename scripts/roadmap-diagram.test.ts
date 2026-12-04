import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

interface CapabilityRow {
  label: string
  percent: number
}

interface CapabilityPillar {
  name: string
  rows: CapabilityRow[]
}

interface Task {
  id: string
  title?: string
  status: string
  percent?: number
}

interface Workstream {
  name: string
  tasks: Task[]
}

type RoadmapInput =
  | { title?: string; pillars: CapabilityPillar[] }
  | { workstreams: Workstream[] }

/** Run the renderer on a roadmap and return its stdout. */
function render(input: RoadmapInput): string {
  const dir = mkdtempSync(join(tmpdir(), 'roadmap-'))
  const file = join(dir, 'roadmap.json')

  writeFileSync(file, JSON.stringify(input))

  return execFileSync('node', ['scripts/roadmap-diagram.mjs', file], {
    encoding: 'utf8',
  }).trimEnd()
}

describe('roadmap-diagram', () => {
  it('renders a capability map with ten-cell bars and aligned columns', () => {
    const output = render({
      title: 'DEMO',
      pillars: [
        {
          name: 'CORE',
          rows: [
            { label: 'Data', percent: 100 },
            { label: 'API', percent: 60 },
          ],
        },
        { name: 'WORK', rows: [{ label: 'Import', percent: 50 }] },
      ],
    })

    const lines = output.split('\n')

    expect(lines[0]).toContain('DEMO')
    expect(lines[1]).toContain('CORE')
    expect(lines[1]).toContain('WORK')
    expect(lines[2]).toContain('Data   ██████████ 100%')
    expect(lines[3]).toContain('API    ██████░░░░  60%')
    expect(lines[2]).toContain('Import █████░░░░░  50%')

    // The second column starts in the same place on every row.
    expect(lines[2].indexOf('Import')).toBe(25)
    expect(lines[3].indexOf('API')).toBe(0)
    expect(lines[1].indexOf('WORK')).toBeGreaterThanOrEqual(25)
  })

  it('renders a task roadmap with statuses and twenty-cell bars', () => {
    const output = render({
      workstreams: [
        {
          name: 'DATA',
          tasks: [
            { id: 'DATA-01', title: 'Import', status: 'done' },
            { id: 'DATA-02', title: 'Export', status: 'next' },
            { id: 'DATA-03', title: 'Search', status: 'partial', percent: 40 },
            { id: 'DATA-04', title: 'Archive', status: 'blocked' },
          ],
        },
      ],
    })

    expect(output).toContain('DATA-01 ████████████████████  DONE    Import')
    expect(output).toContain('DATA-02 ▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶  NEXT    Export')
    expect(output).toContain('DATA-03 ████████░░░░░░░░░░░░   40%  Search')
    expect(output).toContain('DATA-04 ░░░░░░░░░░░░░░░░░░░░  BLOCKED Archive')
  })

  it('refuses a percentage with no source', () => {
    expect(() =>
      render({
        workstreams: [
          { name: 'DATA', tasks: [{ id: 'DATA-01', status: 'partial' }] },
        ],
      }),
    ).toThrow(/percent must be a number/)
  })
})
