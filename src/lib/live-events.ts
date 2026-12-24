import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { dropSharedReads } from './data-client'
import { notebookQueryKeys } from './notebook-data'
import { partQueryKeys } from './experiment-parts'
import { gateQueryKeys } from './experiment-gates'

const homeQueriesByEntity = new Map<string, string[]>(
  Object.entries({
    record: [
      'home-counts',
      'home-reviews',
      'home-materials',
      'home-first-run-experiments',
      'home-recents',
      'home-activity',
      'home-upcoming',
      'home-project-approvals',
    ],
    review_submission: [
      'home-counts',
      'home-reviews',
      'home-recents',
      'home-activity',
      'home-project-approvals',
    ],
    review_decision: [
      'home-counts',
      'home-reviews',
      'home-recents',
      'home-activity',
      'home-project-approvals',
    ],
    signature: [
      'home-counts',
      'home-reviews',
      'home-first-run-certifications',
      'home-recents',
      'home-activity',
    ],
    dataset: [
      'home-counts',
      'home-dataset-issues',
      'home-recents',
      'home-activity',
    ],
    dataset_version: [
      'home-counts',
      'home-dataset-issues',
      'home-recents',
      'home-activity',
    ],
    dataset_schema_field: [
      'home-counts',
      'home-dataset-issues',
      'home-activity',
    ],
    instrument_run: ['home-counts', 'home-activity'],
    calendar_booking: ['home-bookings', 'home-activity', 'home-resources'],
    calendar_booking_participant: [
      'home-bookings',
      'home-activity',
      'home-resources',
    ],
    calendar_resource: ['home-bookings', 'home-activity', 'home-resources'],
    pipeline_run: ['home-counts', 'home-activity'],
    connector_run: ['home-counts', 'home-activity'],
    dataset_import_file: ['home-counts', 'home-activity'],
    project: [
      'home-first-run-projects',
      'home-first-run-people',
      'home-recents',
      'home-activity',
      'home-upcoming-milestones',
    ],
    project_access: [
      'home-counts',
      'home-reviews',
      'home-dataset-issues',
      'home-materials',
      'home-first-run-projects',
      'home-first-run-project-opens',
      'home-first-run-people',
      'home-recents',
      'home-activity',
      'home-upcoming',
      'home-upcoming-milestones',
      'home-project-approvals',
    ],
    block: ['home-recents', 'home-activity'],
    record_link: ['home-recents', 'home-activity'],
    scientific_row: ['home-activity'],
    sheet_instance: ['home-recents', 'home-activity'],
    comment: ['home-activity'],
  }),
)

const changeEventSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  sequence: z.number(),
  entityType: z.string(),
  entityUuid: z.string(),
  operation: z.string(),
  recordId: z.string().nullable(),
  projectId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  actorCredentialId: z.string().nullable(),
  clientId: z.string().nullable(),
  payload: z.record(z.string(), z.json()),
  createdAt: z.string(),
})

export type ChangeEventWire = z.infer<typeof changeEventSchema>

const controlMessageSchema = z.object({
  workspaceId: z.string().optional(),
  resumeFrom: z.number().optional(),
  reason: z.string().optional(),
})

const genericMessageSchema = z.object({ type: z.string().optional() })

function decodeMessage<TSchema extends z.ZodType>(
  schema: TSchema,
  data: string,
): z.output<TSchema> | null {
  try {
    const parsed = schema.safeParse(JSON.parse(data))

    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function payloadId(event: ChangeEventWire, field: string): string | null {
  const parsed = z.string().safeParse(event.payload[field])

  return parsed.success ? parsed.data : null
}

export type LiveConnectionStatus =
  'connecting' | 'live' | 'reconnecting' | 'offline'

export interface LiveStatus {
  status: LiveConnectionStatus

  lastAppliedSeq: number

  workspaceId: string | null

  lastResetReason: string | null
}

export interface EventSourceLike {
  readonly readyState: number
  onopen: (() => void) | null
  onerror: (() => void) | null
  addEventListener: (
    type: string,
    listener: (ev: { type: string; data: string }) => void,
  ) => void
  close: () => void
}

export interface EventSourceFactory {
  (url: string): EventSourceLike
}

export interface LiveEventDeps {
  queryClient: QueryClient
  eventSourceFactory: EventSourceFactory

  url?: string

  getClientId: () => string | null

  keys?: typeof notebookQueryKeys
}

export interface LiveCoordinator {
  connect: () => void

  reconnect: () => void
  disconnect: () => void
  getStatus: () => LiveStatus
  subscribe: (listener: (status: LiveStatus) => void) => () => void
}

const DEFAULT_URL = '/api/events'

export function createLiveEventCoordinator(
  deps: LiveEventDeps,
): LiveCoordinator {
  const url = deps.url ?? DEFAULT_URL
  const keys = deps.keys ?? notebookQueryKeys

  let status: LiveConnectionStatus = 'offline'
  let lastAppliedSeq = 0
  let workspaceId: string | null = null
  let lastResetReason: string | null = null
  let source: EventSourceLike | null = null
  let disposed = false

  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  let reconnectAfter: number | null = null
  const listeners = new Set<(s: LiveStatus) => void>()
  const pendingHomeQueries = new Map<string, readonly [string, string]>()
  let homeInvalidationTimer: ReturnType<typeof setTimeout> | null = null

  function queueHomeInvalidation(
    prefix: string,
    eventWorkspaceId: string,
  ): void {
    pendingHomeQueries.set(`${prefix}:${eventWorkspaceId}`, [
      prefix,
      eventWorkspaceId,
    ])

    if (homeInvalidationTimer !== null) return

    homeInvalidationTimer = setTimeout(() => {
      homeInvalidationTimer = null

      for (const queryKey of pendingHomeQueries.values()) {
        void deps.queryClient.invalidateQueries({ queryKey })
      }

      pendingHomeQueries.clear()
    }, 100)
  }

  function snapshot(): LiveStatus {
    return { status, lastAppliedSeq, workspaceId, lastResetReason }
  }

  function emit(): void {
    const s = snapshot()

    for (const l of listeners) l(s)
  }

  function setStatus(next: LiveConnectionStatus): void {
    if (status === next) return
    status = next
    emit()
  }

  const EVENT_EMIT_WINDOW_MS = 50
  let eventEmitTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleEventEmit(): void {
    if (eventEmitTimer !== null) return
    eventEmitTimer = setTimeout(() => {
      eventEmitTimer = null
      emit()
    }, EVENT_EMIT_WINDOW_MS)
  }

  function applyEvent(event: ChangeEventWire): void {
    if (event.sequence <= lastAppliedSeq) return

    const self = deps.getClientId()

    if (self && event.clientId === self) {
      lastAppliedSeq = event.sequence
      scheduleEventEmit()

      return
    }

    invalidateForEvent(event)
    lastAppliedSeq = event.sequence
    scheduleEventEmit()
  }

  function invalidateForEvent(event: ChangeEventWire): void {
    dropSharedReads()
    const qc = deps.queryClient

    if (
      [
        'create',
        'update',
        'move',
        'delete',
        'archive',
        'restore',
        'link',
        'unlink',
        'quarantine',
        'resolve',
        'reopen',
        'lock',
        'amend',
        'suspend',
        'revoke',
      ].includes(event.operation)
    ) {
      const accessChanged = [
        'project_access',
        'workspace_group',
        'workspace_group_membership',
        'project_access_request',
      ].includes(event.entityType)

      if (accessChanged) {
        void qc.invalidateQueries({
          queryKey: ['workspace-access', event.workspaceId],
        })
      }

      const homeEntity = accessChanged ? 'project_access' : event.entityType

      for (const prefix of homeQueriesByEntity.get(homeEntity) ?? []) {
        queueHomeInvalidation(prefix, event.workspaceId)
      }
    }

    switch (event.entityType) {
      case 'parser':
      case 'parser_version':
      case 'dataset_import_file': {
        void qc.invalidateQueries({
          queryKey: ['parser-settings', event.workspaceId],
        })
        void qc.invalidateQueries({
          queryKey: ['parser-test-files', event.workspaceId],
        })
        void qc.invalidateQueries({ queryKey: ['work-items'] })
        break
      }

      case 'connector_run': {
        void qc.invalidateQueries({ queryKey: ['work-items'] })
        break
      }

      case 'project': {
        void qc.invalidateQueries({
          queryKey: keys.project(event.entityUuid),
        })
        void qc.invalidateQueries({ queryKey: keys.projectsList() })

        void qc.invalidateQueries({ queryKey: ['work-items'] })
        break
      }

      case 'record': {
        void qc.invalidateQueries({
          queryKey: keys.record(event.entityUuid),
        })
        // Sample pages and the samples list (only refetched while open). The
        // tab counts are left to their own refresh: counting is slow at scale.
        void qc.invalidateQueries({
          queryKey: ['ui-port', 'sample', event.entityUuid],
        })
        void qc.invalidateQueries({
          queryKey: ['ui-port', 'sample-events', event.entityUuid],
        })
        void qc.invalidateQueries({
          queryKey: ['ui-port', 'samples', 'page', 'rows'],
        })

        if (event.projectId) {
          void qc.invalidateQueries({
            queryKey: keys.records(event.projectId),
          })
        }

        void qc.invalidateQueries({ queryKey: keys.projectsList() })

        void qc.invalidateQueries({ queryKey: ['work-items'] })
        break
      }

      case 'block': {
        if (event.recordId) {
          void qc.invalidateQueries({
            queryKey: keys.blocks(event.recordId),
          })

          void qc.invalidateQueries({
            queryKey: keys.record(event.recordId),
          })
        }

        break
      }

      case 'record_link': {
        if (event.recordId) {
          void qc.invalidateQueries({
            queryKey: keys.links(event.recordId),
          })
        }

        break
      }

      case 'experiment_part':
      case 'part_completion':
      case 'part_opened':
      case 'gate_opening':
      case 'gate_override':
      case 'part_signoff':
      case 'part_countersign':
      case 'part_amendment':
      case 'part_signoff_request': {
        if (event.recordId) {
          void qc.invalidateQueries({
            queryKey: partQueryKeys.forRecord(event.recordId),
          })
          void qc.invalidateQueries({
            queryKey: gateQueryKeys.forRecord(event.recordId),
          })
          void qc.invalidateQueries({
            queryKey: keys.blocks(event.recordId),
          })
        }

        break
      }

      case 'comment': {
        const revisionId = payloadId(event, 'revisionId')

        if (revisionId !== null) {
          void qc.invalidateQueries({
            queryKey: ['comments', 'revision', revisionId],
          })
        }

        const sheetInstanceId = payloadId(event, 'sheetInstanceId')

        if (sheetInstanceId !== null) {
          void qc.invalidateQueries({
            queryKey: ['comments', 'sheet', sheetInstanceId],
          })

          void qc.invalidateQueries({ queryKey: ['comments', 'record'] })
        }

        if (event.recordId) {
          void qc.invalidateQueries({
            queryKey: ['comments', 'record', event.recordId],
          })
        }

        break
      }

      case 'scientific_table': {
        void qc.invalidateQueries({
          queryKey: ['scientific-table', event.entityUuid],
        })

        if (event.recordId) {
          void qc.invalidateQueries({
            queryKey: ['scientific-tables', event.recordId],
          })
        }

        void qc.invalidateQueries({
          queryKey: ['scientific-rows', event.entityUuid],
        })
        void qc.invalidateQueries({
          queryKey: ['scientific-all-rows', event.entityUuid],
        })
        void qc.invalidateQueries({
          queryKey: ['scientific-calculation-results'],
        })
        break
      }

      case 'scientific_row': {
        const tableId = payloadId(event, 'tableId')

        if (tableId !== null) {
          void qc.invalidateQueries({ queryKey: ['scientific-rows', tableId] })
          void qc.invalidateQueries({
            queryKey: ['scientific-all-rows', tableId],
          })
          void qc.invalidateQueries({
            queryKey: ['scientific-calculation-results'],
          })
        }

        break
      }

      case 'formula': {
        const tableId = payloadId(event, 'tableId')

        if (tableId !== null) {
          void qc.invalidateQueries({ queryKey: ['formula', tableId] })
          void qc.invalidateQueries({
            queryKey: ['scientific-formulas', tableId],
          })
          void qc.invalidateQueries({
            queryKey: ['scientific-dependencies'],
          })
          void qc.invalidateQueries({
            queryKey: ['scientific-calculation-results'],
          })
          void qc.invalidateQueries({ queryKey: ['calculation', tableId] })
        }

        break
      }

      case 'calculation': {
        void qc.invalidateQueries({
          queryKey: ['scientific-calculation-results'],
        })
        const tableId = payloadId(event, 'tableId')

        if (tableId !== null)
          void qc.invalidateQueries({ queryKey: ['calculation', tableId] })
        break
      }

      default: {
        // Unknown entity type: invalidate nothing rather than the whole
        // cache. A future schema entry will map it.
      }
    }
  }

  function handleReset(reason: string, resumeFrom: number): void {
    lastResetReason = reason
    invalidateAllWorkspaceCollections()

    if (source) {
      source.close()
      source = null
    }

    reconnectAfter = resumeFrom
    setStatus('reconnecting')

    if (!disposed) {
      scheduleReconnect(0)
    }
  }

  function invalidateAllWorkspaceCollections(): void {
    const qc = deps.queryClient

    if (workspaceId) {
      for (const prefix of new Set([...homeQueriesByEntity.values()].flat())) {
        void qc.invalidateQueries({ queryKey: [prefix, workspaceId] })
      }

      void qc.invalidateQueries({ queryKey: ['workspace-access', workspaceId] })
    }

    void qc.invalidateQueries({ queryKey: ['notebook'] })
    void qc.invalidateQueries({ queryKey: keys.projectsList() })

    for (const prefix of [
      'scientific-table',
      'scientific-tables',
      'scientific-rows',
      'scientific-all-rows',
      'scientific-formulas',
      'scientific-dependencies',
      'scientific-calculation-results',
      'formula',
      'calculation',
      'comments',
    ])
      void qc.invalidateQueries({ queryKey: [prefix] })
  }

  function scheduleReconnect(delayMs: number): void {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    const next = Math.min(delayMs + 500, 10_000)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null

      if (disposed) return
      openStream()
    }, next)
  }

  function openStream(): void {
    if (disposed) return

    if (source) {
      source.close()
      source = null
    }

    const fullUrl =
      reconnectAfter !== null ? `${url}?after=${reconnectAfter}` : url

    setStatus('connecting')
    const es = deps.eventSourceFactory(fullUrl)
    source = es

    es.addEventListener('open', () => {
      // Wait for `hello` before declaring live; the server sends hello
      // once the workspace is resolved and replay has started.
    })

    es.addEventListener('error', () => {
      if (disposed) return
      setStatus('reconnecting')
    })

    es.addEventListener('change', (ev) => {
      handleChangeMessage(ev.data)
    })
    es.addEventListener('hello', (ev) => {
      handleControlMessage('hello', ev.data)
    })
    es.addEventListener('reset', (ev) => {
      handleControlMessage('reset', ev.data)
    })
    es.addEventListener('bye', (ev) => {
      handleControlMessage('bye', ev.data)
    })

    es.addEventListener('message', (ev) => {
      handleGenericMessage(ev.data)
    })
  }

  function handleChangeMessage(data: string): void {
    const event = decodeMessage(changeEventSchema, data)

    if (!event) return

    if (workspaceId && event.workspaceId !== workspaceId) return
    applyEvent(event)
  }

  function handleControlMessage(
    type: 'hello' | 'reset' | 'bye',
    data: string,
  ): void {
    const payload = decodeMessage(controlMessageSchema, data) ?? {}

    if (type === 'hello') {
      workspaceId = payload.workspaceId ?? workspaceId

      const resumeFrom = payload.resumeFrom ?? 0

      if (resumeFrom > lastAppliedSeq) lastAppliedSeq = resumeFrom
      lastResetReason = null
      reconnectAfter = null

      status = 'live'
      emit()
    } else if (type === 'reset') {
      const reason = payload.reason ?? 'unknown'

      const resumeFrom = payload.resumeFrom ?? lastAppliedSeq

      handleReset(reason, resumeFrom)
    } else {
      const reason = payload.reason ?? 'unknown'

      lastResetReason = reason

      if (source) {
        source.close()
        source = null
      }

      if (reason === 'session_expired') {
        setStatus('offline')
      } else {
        setStatus('reconnecting')

        if (!disposed) scheduleReconnect(1000)
      }
    }
  }

  function handleGenericMessage(data: string): void {
    const payload = decodeMessage(genericMessageSchema, data)

    if (!payload) return

    switch (payload.type) {
      case 'change':
        handleChangeMessage(data)
        break
      case 'hello':
      case 'reset':
      case 'bye':
        handleControlMessage(payload.type, data)
        break
      default:
        break
    }
  }

  return {
    connect() {
      disposed = false

      if (source) return
      openStream()
    },
    reconnect() {
      if (disposed) return

      reconnectAfter = lastAppliedSeq > 0 ? lastAppliedSeq : null
      openStream()
    },
    disconnect() {
      disposed = true

      if (homeInvalidationTimer !== null) {
        clearTimeout(homeInvalidationTimer)
        homeInvalidationTimer = null
      }

      pendingHomeQueries.clear()

      if (eventEmitTimer !== null) {
        clearTimeout(eventEmitTimer)
        eventEmitTimer = null
      }

      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }

      if (source) {
        source.close()
        source = null
      }

      setStatus('offline')
    },
    getStatus() {
      return snapshot()
    },
    subscribe(listener) {
      listeners.add(listener)
      listener(snapshot())

      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function invalidateWorkspaceCollections(
  qc: QueryClient,
  keys: typeof notebookQueryKeys = notebookQueryKeys,
): void {
  void qc.invalidateQueries({ queryKey: ['notebook'] })
  void qc.invalidateQueries({ queryKey: keys.projectsList() })

  for (const prefix of [
    'scientific-table',
    'scientific-tables',
    'scientific-rows',
    'scientific-all-rows',
    'scientific-formulas',
    'scientific-dependencies',
    'scientific-calculation-results',
    'formula',
    'calculation',
  ])
    void qc.invalidateQueries({ queryKey: [prefix] })
}
