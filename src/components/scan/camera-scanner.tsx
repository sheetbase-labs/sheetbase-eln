import { useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'
import { usePhone } from '#/lib/use-phone'
import { useWakeLock } from '#/lib/pwa/wake-lock'

import { SCAN_FORMATS, loadCodeDecoder } from './code-decoder'
import { rich, t } from '#/copy'
import { Notice } from '#/components/ui/alert'

export type CameraScannerState =
  | 'idle'
  | 'starting'
  | 'scanning'
  | 'no-camera-api'
  | 'unsupported'
  | 'denied'
  | 'unavailable'
  | 'error'

export type ScanSource = 'camera' | 'typed'

export interface CameraScannerProps {
  onScan: (code: string, source: ScanSource) => void

  value: string
  onValueChange: (value: string) => void

  busy?: boolean

  formats?: readonly string[]

  intervalMs?: number

  children?: ReactNode
  className?: string
}

const FAILED: readonly CameraScannerState[] = [
  'denied',
  'unavailable',
  'error',
  'unsupported',
  'no-camera-api',
]

function CameraFailure({
  state,
  onStart,
}: {
  state: CameraScannerState
  onStart: () => void
}) {
  const retryable =
    state === 'denied' || state === 'unavailable' || state === 'error'

  return (
    <Notice
      tone="warn"
      action={
        retryable ? (
          <Button onClick={onStart}>{t('common.actions.tryAgain')}</Button>
        ) : undefined
      }
    >
      {STATE_MESSAGE[state]}
    </Notice>
  )
}

function CameraViewfinder({
  state,
  video,
  onStart,
}: {
  state: CameraScannerState
  video: RefObject<HTMLVideoElement | null>
  onStart: () => void
}) {
  const scanning = state === 'scanning'
  const message = STATE_MESSAGE[state]

  const retryable =
    state === 'denied' || state === 'unavailable' || state === 'error'

  const showStart = state === 'idle' || state === 'starting' || retryable

  return (
    <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-inverse-bg text-inverse-text dark:border dark:border-border dark:bg-surface-muted dark:text-fg">
      <video
        ref={video}
        muted
        playsInline
        className={
          scanning ? 'absolute inset-0 size-full object-cover' : 'hidden'
        }
      />
      <div
        aria-hidden="true"
        className="absolute h-[55%] w-[70%] rounded-card border-[3px] border-primary"
      />
      {scanning ? (
        <span className="sr-only" role="status">
          {t('library.scan.cameraScanner.cameraOnPointItAt')}
        </span>
      ) : (
        <div className="relative flex flex-col items-center gap-3 px-6 text-center">
          <Icon name="scan" size={28} />
          {retryable ? (
            <Notice
              tone="bad"
              className="text-left text-fg"
              action={
                <Button variant="primary" size="lg" onClick={onStart}>
                  {t('common.actions.tryAgain')}
                </Button>
              }
            >
              {message}
            </Notice>
          ) : message ? (
            <p className="m-0 text-body" role="status">
              {message}
            </p>
          ) : null}
          {showStart && !retryable ? (
            <Button
              variant="primary"
              size="lg"
              disabled={state === 'starting'}
              onClick={onStart}
            >
              {state === 'starting'
                ? t('library.scan.cameraScanner.startingCamera')
                : t('library.scan.cameraScanner.startCamera')}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}

function TypedCodeForm({
  value,
  onValueChange,
  busy,
  onScan,
  leads,
  camera,
}: {
  value: string
  onValueChange: (value: string) => void
  busy: boolean
  onScan: (code: string, source: ScanSource) => void
  leads: boolean
  camera?: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)

  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = value.trim()

        if (!trimmed) return
        onScan(trimmed, 'typed')

        // A handheld reader types the next code straight over this one.
        if (leads) {
          input.current?.focus()
          input.current?.select()
        }
      }}
    >
      {/* The hint sits under the row, not inside the field: inside it, the
          button lined up with the hint's bottom edge instead of the input. */}
      <div className="flex items-end gap-2">
        <Field
          label={
            leads
              ? t('library.scan.cameraScanner.scanOrTypeAnId')
              : t('library.scan.cameraScanner.cantScanTypeTheId')
          }
          className="min-w-0 flex-1"
        >
          <Input
            ref={input}
            autoFocus={leads}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            placeholder={t('library.scan.cameraScanner.smp0001Exp0001Ins')}
            autoCapitalize="characters"
            autoComplete="off"
            className={leads ? undefined : 'h-11'}
          />
        </Field>
        <Button
          type="submit"
          variant={leads ? 'primary' : 'secondary'}
          size={leads ? 'md' : 'lg'}
          className={leads ? undefined : 'h-11'}
          disabled={!value.trim() || busy}
        >
          {busy
            ? t('library.scan.cameraScanner.finding')
            : t('library.scan.cameraScanner.find')}
        </Button>
        {camera}
      </div>
      <p className="m-0 text-label text-fg-muted">
        {t('library.scan.cameraScanner.identifiersSmpExpInsOr')}
      </p>
    </form>
  )
}

const STATE_MESSAGE: Partial<Record<CameraScannerState, string>> = {
  'no-camera-api': t('library.scan.cameraScanner.thisDeviceCantUseThe'),
  unsupported: t('library.scan.cameraScanner.thisBrowserCantReadLabels'),
  denied: t('library.scan.cameraScanner.cameraAccessWasRefusedAllow'),
  unavailable: t('library.scan.cameraScanner.noCameraWasFoundOn'),
  error: t('library.scan.cameraScanner.theCameraCouldntBeStarted'),
}

interface FormatLabels {
  [format: string]: string
}

const FORMAT_LABEL: FormatLabels = {
  qr_code: t('library.scan.cameraScanner.qrCodes'),
  data_matrix: t('library.scan.cameraScanner.dataMatrix'),
  code_128: t('library.scan.cameraScanner.code128'),
}

function formatList(formats: readonly string[]): string {
  const labels = formats.map((format) => FORMAT_LABEL[format] ?? format)

  if (labels.length < 2) return labels[0] ?? ''

  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`
}

const failureNameSchema = z.object({ name: z.string() })

function cameraFailureState(failureName: string): CameraScannerState {
  if (failureName === 'NotAllowedError' || failureName === 'SecurityError')
    return 'denied'

  if (
    failureName === 'NotFoundError' ||
    failureName === 'DevicesNotFoundError' ||
    failureName === 'OverconstrainedError'
  ) {
    return 'unavailable'
  }

  return 'error'
}

interface CameraSessionProps {
  video: RefObject<HTMLVideoElement | null>
  live: RefObject<{
    onScan: (value: string, source: 'camera') => void
    onValueChange: (value: string) => void
    formats: readonly string[]
    intervalMs: number
    setState: (state: CameraScannerState) => void
    setLastScan: (value: string | null) => void
    setDecoderFormats: (formats: readonly string[] | null) => void
  }>
}

function CameraSession({ video, live }: CameraSessionProps) {
  useEffect(() => {
    const controller = new AbortController()
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout> | undefined

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms)
      })

    void (async () => {
      const mediaDevices =
        typeof navigator === 'undefined' ? undefined : navigator.mediaDevices

      if (!mediaDevices?.getUserMedia) {
        live.current.setState('no-camera-api')

        return
      }

      const decoder = await loadCodeDecoder(window, live.current.formats)

      if (!decoder) {
        live.current.setState('unsupported')

        return
      }

      live.current.setDecoderFormats(decoder.formats ?? null)

      try {
        stream = await mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        })
      } catch (failure) {
        if (failure instanceof DOMException && failure.name === 'AbortError')
          return
        const named = failureNameSchema.safeParse(failure)
        live.current.setState(
          cameraFailureState(named.success ? named.data.name : ''),
        )

        return
      }

      const element = video.current

      if (!element) return
      element.srcObject = stream

      await element.play().catch(() => undefined)

      live.current.setState('scanning')

      let reported: string | null = null

      const scan = async (): Promise<void> => {
        const codes = await decoder.detect(element).catch(() => [])

        const code =
          codes
            .map((candidate) => candidate.trim())
            .find((c) => c.length > 0) ?? null

        if (code === null) reported = null
        else if (code !== reported) {
          reported = code
          live.current.onValueChange(code)
          live.current.setLastScan(code)
          live.current.onScan(code, 'camera')
        }

        await sleep(live.current.intervalMs)

        return scan()
      }

      void scan().catch(() => {})
    })().catch(() => {})

    return () => {
      controller.abort()
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [live, video])

  return null
}

function CameraToggle({
  on,
  onStart,
  onStop,
}: {
  on: boolean
  onStart: () => void
  onStop: () => void
}) {
  return (
    <Button onClick={on ? onStop : onStart}>
      <Icon name="scan" size={14} />
      {on
        ? t('library.scan.cameraScanner.stopCamera')
        : t('library.scan.cameraScanner.startCamera')}
    </Button>
  )
}

function LimitedFormats({
  formats,
  readable,
}: {
  formats: readonly string[]
  readable: readonly string[]
}) {
  const read = new Set(readable)
  const limited = formats.filter((format) => !read.has(format))

  if (limited.length === 0) return null

  return (
    <p
      role="status"
      data-scan-coverage="limited"
      className="m-0 text-label text-fg-muted"
    >
      {t('library.scan.cameraScanner.fromTheCameraThisBrowser', {
        readable: formatList(formats.filter((format) => read.has(format))),
        limited: formatList(limited),
      })}
    </p>
  )
}

export function CameraScanner({
  onScan,
  value,
  onValueChange,
  busy = false,
  formats = SCAN_FORMATS,
  intervalMs = 250,
  children,
  className,
}: CameraScannerProps) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<CameraScannerState>('idle')
  const [lastScan, setLastScan] = useState<string | null>(null)

  const [decoderFormats, setDecoderFormats] = useState<
    readonly string[] | null
  >(null)

  const [session, setSession] = useState(0)

  const latest = useRef({
    onScan,
    onValueChange,
    formats,
    intervalMs,
    setState,
    setLastScan,
    setDecoderFormats,
  })

  useEffect(() => {
    latest.current = {
      onScan,
      onValueChange,
      formats,
      intervalMs,
      setState,
      setLastScan,
      setDecoderFormats,
    }
  }, [
    onScan,
    onValueChange,
    formats,
    intervalMs,
    setState,
    setLastScan,
    setDecoderFormats,
  ])

  const scanning = state === 'scanning'

  useWakeLock(scanning)

  // At a desk the code comes from a keyboard or a handheld reader, which types
  // it, so the box to type in leads and the camera waits to be asked for.
  const leads = !usePhone()
  const failed = FAILED.includes(state)
  const cameraOpen = state !== 'idle'

  const start = () => {
    setState('starting')
    setSession((n) => n + 1)
  }

  const stop = () => {
    setSession(0)
    setState('idle')
    setDecoderFormats(null)
  }

  const typed = (
    <TypedCodeForm
      value={value}
      onValueChange={onValueChange}
      busy={busy}
      onScan={onScan}
      leads={leads}
      camera={
        leads ? (
          <CameraToggle
            on={cameraOpen && !failed}
            onStart={start}
            onStop={stop}
          />
        ) : null
      }
    />
  )

  return (
    <div
      className={cn('flex flex-col gap-4', className)}
      data-camera-state={state}
    >
      {session > 0 ? (
        <CameraSession key={session} video={video} live={latest} />
      ) : null}
      {leads ? typed : null}
      {leads && failed ? <CameraFailure state={state} onStart={start} /> : null}
      {!leads || (cameraOpen && !failed) ? (
        <CameraViewfinder state={state} video={video} onStart={start} />
      ) : null}

      {scanning && decoderFormats ? (
        <LimitedFormats formats={formats} readable={decoderFormats} />
      ) : null}

      {children}

      {leads ? null : typed}

      {lastScan ? (
        <p className="m-0 text-label text-fg-muted">
          {rich('library.scan.cameraScanner.lastScan', {
            lastScan,
            span: (text) => <span className="mono">{text}</span>,
          })}
        </p>
      ) : null}
    </div>
  )
}
