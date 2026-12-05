import * as React from 'react'

import { Button } from '#/components/ui/button'
import { Spinner } from '#/components/ui/spinner'
import { runPluginHook } from '#/lib/extensions/run-client'
import type { PluginFramePoint } from '#/lib/extensions/ui-points'
import type { PluginScreenContext } from './plugin-frame-protocol'
import type { HostEnvironment } from './plugin-host'
import type { PluginHookAnswer } from '#/lib/extensions/run-client'
import { pipelineJsonValueSchema } from '#/lib/pipelines/types'
import type { ScreenNotice, ScreenResult } from '#/lib/extensions/screens'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { PluginFrame } from './plugin-frame'
import type { PluginFrameLinkOptions } from './use-plugin-frame-link'
import { PluginView } from './plugin-view'
import type { PluginValues } from './plugin-view'
import { TONE_CLASSES } from './tone'

type PluginScreenPoint = Extract<PluginFramePoint, 'blocks' | 'panels'>

export interface PluginScreenProps {
  extensionKey: string
  pluginName: string
  point: PluginScreenPoint
  itemId: string
  title: string

  source: 'screen' | 'ui'
  context: PluginScreenContext
  state?: unknown
  onState?: PluginFrameLinkOptions['onState']
  operations: Record<string, 'read' | 'write'>

  scopes?: readonly string[]

  insertBelow?: HostEnvironment['insertBelow']
  className?: string
}

export function PluginScreen(props: PluginScreenProps) {
  if (props.source === 'ui')
    return (
      <PluginFrame
        extensionKey={props.extensionKey}
        pluginName={props.pluginName}
        point={props.point}
        itemId={props.itemId}
        title={props.title}
        context={props.context}
        state={props.state}
        operations={props.operations}
        scopes={props.scopes}
        insertBelow={props.insertBelow}
        onState={props.onState}
        className={props.className}
      />
    )

  return <PythonScreen {...props} />
}

function PythonScreen({
  extensionKey,
  point,
  itemId,
  context,
  state,
  onState,
  className,
}: PluginScreenProps) {
  const [result, setResult] = React.useState<ScreenResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<ScreenNotice | null>(null)
  const kept = React.useRef<unknown>(state)
  const contextJson = JSON.stringify(context)

  const stableContext = React.useMemo<PluginScreenContext>(
    () => JSON.parse(contextJson),
    [contextJson],
  )

  const keep = React.useRef(onState)

  React.useLayoutEffect(() => {
    keep.current = onState
  })

  const run = React.useCallback(
    async (event: { action: string; values: PluginValues } | null) => {
      setBusy(true)
      setError(null)

      try {
        const answer = await runPluginHook<
          Extract<PluginHookAnswer, { kind: 'screen' }>
        >({
          kind: 'screen',
          extensionKey,
          point,
          itemId,
          context: stableContext,
          state: kept.current,
          event,
        })

        setResult(answer)
        setNotice(answer.notice ?? null)

        const nextState = pipelineJsonValueSchema.safeParse(answer.state)

        if (
          event !== null &&
          nextState.success &&
          JSON.stringify(nextState.data) !== JSON.stringify(kept.current)
        ) {
          kept.current = nextState.data
          keep.current?.(nextState.data)
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        setBusy(false)
      }
    },
    [extensionKey, point, itemId, stableContext],
  )

  React.useEffect(() => {
    void run(null)
  }, [run])

  if (error && !result)
    return (
      <div className={cn('flex flex-col items-start gap-2', className)}>
        <p role="alert" className="m-0 text-body text-danger-text">
          {t('plugins.screen.failed', { reason: error })}
        </p>
        <Button size="sm" onClick={() => void run(null)}>
          {t('plugins.screen.retry')}
        </Button>
      </div>
    )

  if (!result)
    return (
      <div className={cn('flex items-center gap-2 text-fg-muted', className)}>
        <Spinner />
        <span className="text-body">{t('plugins.screen.loading')}</span>
      </div>
    )

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {notice ? (
        <p
          role="status"
          className={cn(
            'm-0 rounded-md px-2.5 py-1.5 text-body',
            TONE_CLASSES[notice.tone],
          )}
        >
          {notice.text}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-body text-danger-text">
          {error}
        </p>
      ) : null}
      <PluginView
        view={result.view}
        busy={busy}
        onEvent={(action, values) => void run({ action, values })}
      />
    </div>
  )
}
