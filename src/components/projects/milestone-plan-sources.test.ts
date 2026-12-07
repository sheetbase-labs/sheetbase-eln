import { describe, expect, it } from 'vitest'
import type { MilestoneTemplate } from '#/lib/milestone-templates'
import { templateDueDate, templateSpanDays } from '#/lib/milestone-templates'
import type { StudyTask } from '#/lib/planner'
import { planSources } from './milestone-plan-sources'

const task = (patch: Partial<StudyTask>): StudyTask =>
  // SAFETY: planSources reads only the fields set here.
  ({
    id: 'task',
    projectId: 'other',
    workstreamId: null,
    taskType: 'milestone',
    title: 'Milestone',
    dueAt: null,
    clientVisible: false,
    ...patch,
  }) as StudyTask

const template: MilestoneTemplate = {
  id: 'tpl',
  workspaceId: 'ws',
  name: 'Process transfer',
  description: null,
  phases: [{ name: 'Upstream' }],
  milestones: [
    {
      title: 'Report',
      offsetDays: 30,
      phase: null,
      clientVisible: true,
      conditions: [],
    },
    {
      title: 'Kick-off',
      offsetDays: 0,
      phase: 'Upstream',
      clientVisible: false,
      conditions: ['Scope signed'],
    },
  ],
  version: 1,
  updatedAt: '2026-12-07T00:00:00Z',
}

describe('planSources', () => {
  it('lists saved templates first, in due order', () => {
    const sources = planSources({
      templates: [template],
      tasks: [],
      workstreams: [],
      projects: [],
      projectId: 'mine',
    })

    expect(sources).toHaveLength(1)
    expect(sources[0]?.kind).toBe('template')
    expect(sources[0]?.sourceId).toBe('tpl')
    expect(sources[0]?.milestones.map((m) => [m.title, m.offsetDays])).toEqual([
      ['Kick-off', 0],
      ['Report', 30],
    ])
  })

  it('turns other projects’ milestones into day offsets with phase names', () => {
    const sources = planSources({
      templates: [],
      tasks: [
        task({ id: 'b', title: 'Second', dueAt: '2027-01-11T00:00:00Z' }),
        task({
          id: 'a',
          title: 'First',
          dueAt: '2027-01-01T00:00:00Z',
          workstreamId: 'ws-1',
          clientVisible: true,
        }),
        task({ id: 'mine', projectId: 'mine', dueAt: '2027-01-01T00:00:00Z' }),
        task({ id: 'plain', taskType: 'task', dueAt: '2027-01-01T00:00:00Z' }),
      ],
      workstreams: [{ id: 'ws-1', name: 'Upstream' }],
      projects: [{ id: 'other', title: 'AAV9 process transfer' }],
      projectId: 'mine',
    })

    expect(sources).toHaveLength(1)
    expect(sources[0]?.title).toBe('AAV9 process transfer')
    expect(sources[0]?.milestones).toEqual([
      {
        key: 'a',
        title: 'First',
        offsetDays: 0,
        phase: 'Upstream',
        clientVisible: true,
      },
      {
        key: 'b',
        title: 'Second',
        offsetDays: 10,
        phase: null,
        clientVisible: false,
      },
    ])
  })
})

describe('template dates', () => {
  it('adds the offset to the start date across months', () => {
    expect(templateDueDate('2027-01-25', 10)).toBe('2027-02-04')
    expect(templateDueDate('2027-03-01', 0)).toBe('2027-03-01')
  })

  it('spans to the last milestone', () => {
    expect(templateSpanDays(template)).toBe(30)
    expect(templateSpanDays({ milestones: [] })).toBe(0)
  })
})
