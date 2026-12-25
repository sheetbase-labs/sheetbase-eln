import { describe, expect, it, vi } from 'vitest'

import { createDataClient } from './data-client'
import { toCalendarBooking, toCalendarInstrument } from './calendar'
import type { CalendarBookingWire, CalendarInstrumentWire } from './calendar'
import {
  bookingsOn,
  fetchHomeExperiments,
  fetchHomeMilestones,
  fetchMyBookingIds,
  freeInstruments,
  homeDueText,
  homeIsoDay,
  homeTasks,
  minuteOfDay,
  placeBookings,
  projectLanes,
  tasksOn,
  timelineAt,
  timelineWeeks,
  timelineWindow,
} from './home-plan'
import type { HomeExperiment, HomeWork } from './home-plan'

const NOW = new Date('2026-09-25T09:30:00.000Z')
const TZ = 'Europe/London'
const TODAY = '2026-09-25'

const booking = (id: string, from: string, to: string, more = {}) => {
  const wire: CalendarBookingWire = {
    id,
    workspace_id: 'ws-1',
    resource_id: 'resource-1',
    project_id: null,
    title: id,
    status: 'confirmed',
    all_day: false,
    starts_at: from,
    ends_at: to,
    timezone: TZ,
    location: null,
    color: null,
    notes: null,
    linked_experiment_record_id: null,
    linked_experiment_identifier: null,
    linked_experiment_title: null,
    metadata_version: 1,
    cancelled_at: null,
    created_at: from,
    updated_at: from,
    created_by_user_id: null,
    updated_by_user_id: null,
    ...more,
  }

  return toCalendarBooking(wire)
}

const experiment = (overrides: Partial<HomeExperiment>): HomeExperiment => ({
  id: 'rec-1',
  identifier: 'EXP-0142',
  title: 'Depth filter screening',
  status: 'in_progress',
  projectId: 'p1',
  plannedEnd: '2026-09-29',
  createdAt: '2026-09-20T08:00:00.000Z',
  createdBy: 'me',
  ...overrides,
})

const work = (overrides: Partial<HomeWork>): HomeWork => ({
  reviews: [],
  datasetIssues: [],
  materials: [],
  experiments: [],
  milestones: [],
  projects: [{ id: 'p1', title: 'AAV9 process transfer' }],
  userId: 'me',
  now: NOW,
  timeZone: TZ,
  ...overrides,
})

describe('days', () => {
  it('reads the day and the minute in the lab’s time zone, not UTC', () => {
    const late = new Date('2026-09-25T23:30:00.000Z')

    expect(homeIsoDay(late, TZ)).toBe('2026-09-26')
    expect(minuteOfDay(late, TZ)).toBe(30)
    expect(minuteOfDay(new Date('2026-09-25T23:00:00.000Z'), TZ)).toBe(0)
  })

  it('says how late or how soon something is due', () => {
    expect(homeDueText('2026-09-24', TODAY)).toBe('Due 1 day ago')
    expect(homeDueText('2026-09-20', TODAY)).toBe('Due 5 days ago')
    expect(homeDueText(TODAY, TODAY)).toBe('Due today')
    expect(homeDueText('2026-09-26', TODAY)).toBe('Due tomorrow')
    expect(homeDueText('2026-10-02', TODAY)).toMatch(/^Due 2 Oct/)
  })
})

describe('homeTasks', () => {
  const tasks = homeTasks(
    work({
      reviews: [
        {
          id: 's1',
          revisionId: 'rev-1',
          identifier: 'EXP-0131',
          title: 'Stability pull',
          submittedByName: 'Priya S.',
          dueAt: '2026-09-23T12:00:00.000Z',
        },
      ],
      datasetIssues: [
        {
          id: 'ds-1',
          identifier: 'DS-0298',
          rowId: 'row-1',
          fieldId: 'field-1',
          label: '2 values outside range',
          detail: 'Above the limit',
        },
      ],
      materials: [
        {
          recordId: 'mat-1',
          identifier: 'MAT-0420',
          title: 'Filter train C',
          dueAt: '2026-09-28T12:00:00.000Z',
          reason: 'expiring',
        },
      ],
      milestones: [
        {
          id: 'm1',
          title: 'Train selected',
          projectId: 'p1',
          done: false,
          dueAt: '2026-09-28T12:00:00.000Z',
        },
        {
          id: 'm2',
          title: 'Already delivered',
          projectId: 'p1',
          done: true,
          dueAt: '2026-09-24T12:00:00.000Z',
        },
      ],
      experiments: [
        experiment({}),
        experiment({ id: 'theirs', createdBy: 'someone-else' }),
        experiment({ id: 'undated', plannedEnd: null }),
        experiment({ id: 'submitted', status: 'in_review' }),
        experiment({ id: 'archived-project', projectId: 'p9' }),
      ],
    }),
  )

  it('links each one to the thing itself', () => {
    expect(tasks.map((task) => [task.kind, task.to])).toEqual([
      ['review', '/review/rev-1'],
      [
        'dataset',
        expect.stringMatching(/^\/datasets\/ds-1\/rows\?.*row=row-1/),
      ],
      ['material', '/materials/mat-1'],
      ['milestone', '/projects/p1/milestones'],
      ['experiment', '/records/rec-1'],
    ])
  })

  it('leaves out other people’s experiments, undated ones, those in review and those in archived projects', () => {
    expect(tasks.filter((task) => task.kind === 'experiment')).toHaveLength(1)
  })

  it('says who, when and where, and marks what is late', () => {
    expect(tasks[0]).toMatchObject({
      meta: 'Priya S. · Due 2 days ago',
      late: true,
    })
    expect(tasks[2]).toMatchObject({
      meta: 'Lot expires in 3 days',
      late: false,
    })
    expect(tasks[4].meta).toMatch(/^Due 29 Sept? · AAV9 process transfer$/)
  })

  it('puts late and undated work on today, and the rest on its own day', () => {
    expect(tasksOn(tasks, TODAY, TODAY).map((task) => task.kind)).toEqual([
      'review',
      'dataset',
    ])
    expect(
      tasksOn(tasks, '2026-09-28', TODAY).map((task) => task.kind),
    ).toEqual(['material', 'milestone'])
    expect(tasksOn(tasks, '2026-09-27', TODAY)).toEqual([])
  })
})

describe('placeBookings', () => {
  const lanes = (...args: Parameters<typeof placeBookings>) =>
    placeBookings(...args).map((item) => [
      item.booking.id,
      item.from / 60,
      item.to / 60,
      `${item.lane + 1}/${item.lanes}`,
    ])

  it('splits the width only where bookings overlap', () => {
    expect(
      lanes(
        [
          booking('c', '2026-09-25T13:00:00Z', '2026-09-25T14:00:00Z'),
          booking('a', '2026-09-25T08:00:00Z', '2026-09-25T09:00:00Z'),
          booking('b', '2026-09-25T11:00:00Z', '2026-09-25T15:00:00Z'),
          booking('d', '2026-09-25T14:00:00Z', '2026-09-25T15:00:00Z'),
        ],
        TODAY,
        TZ,
      ),
    ).toEqual([
      ['a', 9, 10, '1/1'],
      ['b', 12, 16, '1/2'],
      ['c', 14, 15, '2/2'],
      ['d', 15, 16, '2/2'],
    ])
  })

  it('cuts an overnight booking to the day, and leaves all-day ones out', () => {
    const overnight = booking(
      'night',
      '2026-09-24T21:00:00Z',
      '2026-09-25T07:00:00Z',
    )

    const allDay = booking(
      'shutdown',
      '2026-09-24T23:00:00Z',
      '2026-09-25T23:00:00Z',
      { all_day: true },
    )

    expect(lanes([overnight, allDay], TODAY, TZ)).toEqual([
      ['night', 0, 8, '1/1'],
    ])
    expect(lanes([overnight], '2026-09-24', TZ)).toEqual([
      ['night', 22, 24, '1/1'],
    ])
    // It ends at local midnight, so the next day does not have it.
    expect(bookingsOn([allDay], TODAY, TZ)).toHaveLength(1)
    expect(bookingsOn([allDay], '2026-09-26', TZ)).toHaveLength(0)
  })
})

describe('the project timeline', () => {
  it('puts today two weeks in, and marks every Monday', () => {
    const window = timelineWindow(TODAY)

    expect(timelineAt(window, NOW.getTime())).toBeCloseTo((14 / 49) * 100, 0)
    expect(timelineAt(window, 0)).toBe(0)
    expect(
      timelineWeeks(window).every((week) => new Date(week).getUTCDay() === 1),
    ).toBe(true)
  })

  it('leads with the person’s own projects and drops those with nothing dated', () => {
    const lanes = projectLanes(
      work({
        projects: [
          { id: 'none', title: 'Nothing dated' },
          { id: 'theirs', title: 'Theirs' },
          { id: 'p1', title: 'Mine' },
        ],
        experiments: [
          experiment({ id: 'x', projectId: 'none', plannedEnd: null }),
          experiment({ id: 'y', projectId: 'theirs', createdBy: 'other' }),
          experiment({ id: 'z', projectId: 'theirs', createdBy: 'other' }),
          experiment({ id: 'later', plannedEnd: '2026-10-09' }),
          experiment({ id: 'sooner', plannedEnd: '2026-09-26' }),
          experiment({ id: 'reviewing', status: 'in_review' }),
        ],
        milestones: [
          {
            id: 'long-done',
            title: 'Old',
            projectId: 'p1',
            done: true,
            dueAt: '2026-08-01T12:00:00Z',
          },
          {
            id: 'long-late',
            title: 'Overdue',
            projectId: 'p1',
            done: false,
            dueAt: '2026-08-01T12:00:00Z',
          },
        ],
      }),
    )

    expect(lanes.map((lane) => lane.project.title)).toEqual(['Mine', 'Theirs'])
    expect(lanes[0]).toMatchObject({ running: 2, inReview: 1 })
    expect(lanes[0].runs.map((run) => run.id)).toEqual(['sooner', 'later'])
    expect(lanes[0].milestones.map((m) => m.id)).toEqual(['long-late'])
  })
})

describe('freeInstruments', () => {
  const instrument = (id: string, more = {}) => {
    const wire: CalendarInstrumentWire = {
      id,
      display_id: id,
      name: id,
      location: null,
      retired_at: null,
      ...more,
    }

    return toCalendarInstrument(wire)
  }

  it('lists what nobody has now, and until when', () => {
    expect(
      freeInstruments(
        [
          instrument('busy'),
          instrument('later'),
          instrument('free'),
          instrument('retired', { retired_at: '2026-01-01T00:00:00Z' }),
        ],
        [
          booking('1', '2026-09-25T09:00:00Z', '2026-09-25T10:00:00Z', {
            resource_id: 'busy',
          }),
          booking('2', '2026-09-25T13:00:00Z', '2026-09-25T14:00:00Z', {
            resource_id: 'later',
          }),
          booking('3', '2026-09-26T13:00:00Z', '2026-09-26T14:00:00Z', {
            resource_id: 'free',
          }),
        ],
        NOW,
        TZ,
      ).map((item) => [item.id, item.label]),
    ).toEqual([
      ['later', 'Free until 14:00'],
      ['free', 'Free all day'],
    ])
  })
})

describe('the reads', () => {
  const clientReturning = (rows: object[]) => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(rows)),
    )

    return {
      client: createDataClient(fetchImpl),
      url: () => {
        const target = fetchImpl.mock.calls.at(0)?.[0]

        return decodeURIComponent(
          target instanceof Request ? target.url : (target?.toString() ?? ''),
        )
      },
      calls: fetchImpl,
    }
  }

  it('reads live experiments and drops the finished ones', async () => {
    const row = {
      id: 'a',
      identifier: 'EXP-1',
      title: 'A',
      status: 'in_progress',
      project_id: null,
      planned_end: null,
      created_at: '2026-09-20T08:00:00Z',
      created_by_user_id: 'me',
    }

    const { client, url } = clientReturning([
      row,
      { ...row, id: 'b', status: 'done' },
    ])

    expect(
      (await fetchHomeExperiments(client, 'ws-1')).map((item) => item.id),
    ).toEqual(['a'])
    expect(url()).toContain('archived_at=is.null&deleted_at=is.null')
  })

  it('reads every open milestone, and finished ones only while they show', async () => {
    const { client, url } = clientReturning([
      {
        id: 'm',
        title: 'M',
        project_id: 'p1',
        status: 'completed',
        due_at: '2026-09-24T12:00:00Z',
      },
    ])

    expect(
      await fetchHomeMilestones(client, '2026-09-11T12:00:00.000Z'),
    ).toEqual([
      {
        id: 'm',
        title: 'M',
        projectId: 'p1',
        done: true,
        dueAt: '2026-09-24T12:00:00Z',
      },
    ])
    expect(url()).toContain(
      'or=(status.neq.completed,due_at.gte.2026-09-11T12:00:00.000Z)',
    )
  })

  it('asks nothing when there is no booking to ask about', async () => {
    const { client, calls } = clientReturning([])

    expect(await fetchMyBookingIds(client, 'me', [])).toEqual([])
    expect(calls).not.toHaveBeenCalled()
  })
})
