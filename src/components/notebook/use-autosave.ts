import * as React from 'react'

export type AutosaveStatus =
  'clean' | 'dirty' | 'saving' | 'retrying' | 'offline' | 'failed' | 'conflict'

export interface SaveResult<T> {
  ok: boolean

  kind?: 'conflict' | 'validation' | 'transient'

  message?: string

  serverValue?: T
}

export interface UseAutosaveOptions<T> {
  initialValue: T

  validate: (value: T) => string[]

  save: (value: T) => Promise<SaveResult<T>>

  debounceMs?: number

  maxRetries?: number

  initialBackoffMs?: number

  offline?: boolean

  touched?: boolean
}

export interface UseAutosaveResult<T> {
  draft: T
  setDraft: React.Dispatch<React.SetStateAction<T>>
  status: AutosaveStatus

  statusLabel: string

  error: string | null

  serverValue: T | null

  validationErrors: string[]

  flush: () => void

  cancelPending: () => void

  discardDraft: () => void

  retry: () => void

  hasUnsavedWork: boolean
}

const DEFAULT_DEBOUNCE_MS = 800
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_BACKOFF_MS = 500

const STATUS_LABELS: Record<AutosaveStatus, string> = {
  clean: 'Saved',
  dirty: 'Editing…',
  saving: 'Saving…',
  retrying: 'Retrying…',
  offline: 'Offline — will save when reconnected',
  failed: 'Save failed',
  conflict: 'Conflict — needs review',
}

async function runSave<T>(
  save: (value: T) => Promise<SaveResult<T>>,
  value: T,
): Promise<SaveResult<T>> {
  try {
    return await save(value)
  } catch (err) {
    return {
      ok: false,
      kind: 'transient',
      message: err instanceof Error ? err.message : 'Save failed.',
    }
  }
}

export function useAutosave<T extends object>({
  initialValue,
  validate,
  save,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  initialBackoffMs = DEFAULT_BACKOFF_MS,
  offline = false,
  touched = false,
}: UseAutosaveOptions<T>): UseAutosaveResult<T> {
  const [draft, setDraftState] = React.useState<T>(initialValue)
  const [status, setStatus] = React.useState<AutosaveStatus>('clean')
  const [error, setError] = React.useState<string | null>(null)
  const [serverValue, setServerValue] = React.useState<T | null>(null)
  const initialSerialized = JSON.stringify(initialValue)

  const [renderedCanonical, setRenderedCanonical] =
    React.useState(initialSerialized)

  if (renderedCanonical !== initialSerialized) {
    setRenderedCanonical(initialSerialized)

    if (status === 'clean') {
      setServerValue(null)
      setError(null)
      setDraftState(initialValue)
    } else if (status === 'conflict') {
      setServerValue(initialValue)
    }
  }

  const revisionRef = React.useRef(0)
  const draftRef = React.useRef(initialValue)
  const initialRef = React.useRef(initialValue)
  const initialSerializedRef = React.useRef(initialSerialized)
  const inFlightRef = React.useRef(false)
  const pendingAfterFlightRef = React.useRef(false)
  const retryCountRef = React.useRef(0)
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )

  const offlineRef = React.useRef<boolean>(offline)
  const touchedRef = React.useRef(touched)
  const saveRef = React.useRef(save)
  const validateRef = React.useRef(validate)
  const statusRef = React.useRef<AutosaveStatus>('clean')
  const mountedRef = React.useRef(true)

  React.useLayoutEffect(() => {
    saveRef.current = save
    validateRef.current = validate
    offlineRef.current = offline
    touchedRef.current = touched
    statusRef.current = status
  }, [save, validate, offline, touched, status])

  React.useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)

      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    }
  }, [])

  const setStatusSafe = React.useCallback((next: AutosaveStatus) => {
    statusRef.current = next

    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change
    if (mountedRef.current) setStatus(next)
  }, [])

  function clearTimers() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }

  React.useLayoutEffect(() => {
    if (initialSerializedRef.current === initialSerialized) return
    initialSerializedRef.current = initialSerialized
    initialRef.current = initialValue
    const current = statusRef.current

    if (current === 'clean') {
      draftRef.current = initialValue
      revisionRef.current = 0
      retryCountRef.current = 0
    }
  }, [initialSerialized, initialValue])

  function setDraft(next: React.SetStateAction<T>) {
    const resolved =
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Preserve React callable dispatch, including functions from other realms.
      typeof next === 'function' ? next(draftRef.current) : next

    draftRef.current = resolved
    revisionRef.current += 1

    if (statusRef.current === 'failed') {
      const errs = validateRef.current(resolved)

      if (errs.length === 0) {
        setError(null)
      }
    }

    if (statusRef.current !== 'conflict') {
      setStatusSafe('dirty')
    }

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)

    if (offlineRef.current) {
      setStatusSafe('offline')
    } else {
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        void startSave(resolved, revisionRef.current)
      }, debounceMs)
    }

    setDraftState(resolved)
  }

  const startSave = React.useCallback(
    async (value: T, savedRevision: number): Promise<void> => {
      const errs = validateRef.current(value)

      if (errs.length > 0) {
        if (touchedRef.current) {
          setError(errs.join('; '))
          setStatusSafe('failed')
        } else {
          setStatusSafe('dirty')
        }

        return
      }

      if (offlineRef.current) {
        setStatusSafe('offline')

        return
      }

      if (inFlightRef.current) {
        pendingAfterFlightRef.current = true

        return
      }

      inFlightRef.current = true
      setStatusSafe('saving')
      const result = await runSave(saveRef.current, value)

      if (!mountedRef.current) return
      inFlightRef.current = false

      if (result.ok) {
        retryCountRef.current = 0
        setError(null)
        setServerValue(null)

        if (revisionRef.current === savedRevision) {
          setStatusSafe('clean')
          pendingAfterFlightRef.current = false
        } else {
          pendingAfterFlightRef.current = false
          setStatusSafe('dirty')

          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)

          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
          if (offlineRef.current) {
            setStatusSafe('offline')
          } else {
            debounceTimerRef.current = setTimeout(() => {
              debounceTimerRef.current = null
              void startSave(draftRef.current, revisionRef.current)
            }, 0)
          }
        }

        return
      }

      if (result.kind === 'conflict') {
        retryCountRef.current = 0
        setError(result.message ?? 'The block changed elsewhere.')
        setServerValue(result.serverValue ?? initialRef.current)
        setStatusSafe('conflict')

        return
      }

      if (result.kind === 'validation') {
        retryCountRef.current = 0
        setError(result.message ?? 'The block failed validation.')
        setStatusSafe('failed')

        return
      }

      retryCountRef.current += 1

      if (retryCountRef.current > maxRetries) {
        setError(result.message ?? 'Save failed after several attempts.')
        setStatusSafe('failed')

        return
      }

      setError(result.message ?? 'Save failed. Retrying…')
      setStatusSafe('retrying')
      const backoff = initialBackoffMs * 2 ** (retryCountRef.current - 1)
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null

        void startSave(draftRef.current, revisionRef.current)
      }, backoff)
    },
    [initialBackoffMs, maxRetries, setStatusSafe],
  )

  function flush() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }

    if (statusRef.current === 'conflict') {
      return
    }

    if (statusRef.current === 'clean') {
      return
    }

    void startSave(draftRef.current, revisionRef.current)
  }

  function discardDraft() {
    clearTimers()
    const canonical = serverValue ?? initialRef.current
    draftRef.current = canonical
    revisionRef.current += 1
    retryCountRef.current = 0
    setServerValue(null)
    setError(null)
    setDraftState(canonical)
    setStatusSafe('clean')
  }

  function retry() {
    clearTimers()
    retryCountRef.current = 0
    setServerValue(null)
    setError(null)

    setStatusSafe('dirty')
    void startSave(draftRef.current, revisionRef.current)
  }

  React.useEffect(() => {
    if (!offline && statusRef.current === 'offline') {
      setStatusSafe('dirty')

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        void startSave(draftRef.current, revisionRef.current)
      }, debounceMs)
    }
  }, [offline, debounceMs, setStatusSafe, startSave])

  const validationErrors = validateRef.current(draft)

  return {
    draft,
    setDraft,
    status,
    statusLabel: STATUS_LABELS[status],
    error,
    serverValue,
    validationErrors,
    flush,
    cancelPending: clearTimers,
    discardDraft,
    retry,
    hasUnsavedWork: status !== 'clean',
  }
}
