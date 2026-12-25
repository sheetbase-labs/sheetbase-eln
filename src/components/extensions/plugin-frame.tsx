import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { Spinner } from '#/components/ui/spinner'
import { PluginTable } from './plugin-table'
import type { HostEnvironment } from './plugin-host'
import type { PluginFramePoint } from '#/lib/extensions/ui-points'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { usePluginFrameLink } from './use-plugin-frame-link'
import type { PluginFrameLinkOptions } from './use-plugin-frame-link'
import type { PluginScreenContext } from './plugin-frame-protocol'

export { readTheme } from './plugin-frame-protocol'

export interface PluginFrameProps {
  extensionKey: string
  pluginName: string
  point: PluginFramePoint
  itemId: string
  title: string
  context: PluginScreenContext
  state?: unknown

  operations: Record<string, 'read' | 'write'>

  scopes?: readonly string[]

  insertBelow?: HostEnvironment['insertBelow']

  onState?: PluginFrameLinkOptions['onState']

  onEmit?: PluginFrameLinkOptions['onEmit']

  fill?: boolean

  persist?: string
  className?: string
}

export function PluginFrame(props: PluginFrameProps) {
  const {
    extensionKey,
    pluginName,
    point,
    itemId,
    title,
    context,
    state,
    operations,
    scopes,
    insertBelow,
    onState,
    onEmit,
    fill,
    persist,
    className,
  } = props

  const { frame, ready, height, table, asking } = usePluginFrameLink({
    extensionKey,
    point,
    context,
    state,
    operations,
    scopes,
    insertBelow,
    onState,
    onEmit,
    persist,
  })

  return (
    <div
      className={cn(
        fill && !table && 'h-full',
        fill && table && 'overflow-y-auto',
        className,
      )}
    >
      <div
        className={cn(
          'relative',
          fill && !table && 'h-full',
          // A screen's own edge is 12 px in: this brings its controls in line
          // with the page's title and the table under them.
          fill && table && 'px-1 md:px-3',
        )}
      >
        {!ready ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Spinner />
          </div>
        ) : null}
        <iframe
          ref={frame}
          title={t('plugins.screen.frameTitle', {
            name: title,
            plugin: pluginName,
          })}
          src={`/api/plugins/${extensionKey}/ui/${itemId}?point=${point}`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          loading="lazy"
          className="block w-full border-0 bg-transparent"
          style={{ height: fill && !table ? '100%' : height }}
        />
      </div>
      {table ? <PluginTable table={table} flush={fill} /> : null}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) asking?.decide(false)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('plugins.screen.askTitle', {
                plugin: pluginName,
                operation: asking?.operation ?? '',
              })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {asking?.detail ? `${asking.detail} ` : ''}
              {t('plugins.screen.askBody')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel>
              {t('plugins.screen.askCancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction onClick={() => asking?.decide(true)}>
              {t('plugins.screen.askRun')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  )
}
