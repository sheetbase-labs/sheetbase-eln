import * as React from 'react'

import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { Icon } from '#/components/icons'
import { SectionHeading } from '#/components/ui/section-heading'

export type ChartMode = 'live' | 'snapshot'

export interface ChartFrameProps {
  title: string
  subtitle?: string

  provenance?: string
  mode?: ChartMode

  alt?: string
  legend?: React.ReactNode

  caption?: string
  actions?: React.ReactNode
  loading?: boolean
  children?: React.ReactNode
  className?: string

  hideTitle?: boolean

  /** No box or rules of its own. */
  plain?: boolean
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void

  fill?: boolean
}

export function ChartFrame({
  title,
  subtitle,
  provenance,
  mode = 'live',
  alt,
  legend,
  caption,
  actions,
  loading = false,
  children,
  className,
  hideTitle = false,
  plain = false,
  expanded = false,
  onExpandedChange,
  fill = false,
}: ChartFrameProps) {
  const titleId = React.useId()
  const altId = React.useId()

  return (
    <figure
      className={cn(
        !plain && 'rounded-lg border bg-surface shadow-xs',
        fill && 'flex h-full min-h-0 flex-col overflow-hidden',
        className,
      )}
      aria-labelledby={titleId}
      aria-describedby={alt ? altId : undefined}
    >
      <ChartHeading
        title={title}
        titleId={titleId}
        hideTitle={hideTitle}
        mode={mode}
        subtitle={subtitle}
        actions={actions}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        loading={loading}
      />

      <div
        className={cn(
          hideTitle || fill ? 'min-h-0 flex-1 overflow-hidden' : 'p-4',
          fill && 'flex flex-col',
          fill && !hideTitle && 'px-3 pb-2 pt-1',
          fill && hideTitle && 'h-full',
        )}
      >
        {loading ? (
          <div className="space-y-2" aria-busy="true" aria-live="polite">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          children
        )}
      </div>

      {alt ? (
        <p id={altId} className="sr-only">
          {alt}
        </p>
      ) : null}

      <ChartFootnotes
        provenance={provenance}
        caption={caption}
        legend={legend}
        fill={fill}
        plain={plain}
      />
    </figure>
  )
}

function ChartFootnotes({
  provenance,
  caption,
  legend,
  fill,
  plain,
}: Pick<
  ChartFrameProps,
  'provenance' | 'caption' | 'legend' | 'fill' | 'plain'
>) {
  return (
    <>
      {provenance ? (
        <p className="border-t px-4 py-2 text-caption text-fg-muted">
          {provenance}
        </p>
      ) : null}

      {caption ? (
        <p
          className={cn(
            'm-0 shrink-0 whitespace-pre-line border-t px-4 text-label text-fg-muted',
            fill ? 'py-1.5' : 'py-3',
          )}
        >
          {caption}
        </p>
      ) : null}
      {legend ? (
        <div
          role="region"
          aria-label={t('data.chartFrame.ariaChartLegend')}
          tabIndex={fill ? 0 : undefined}
          className={cn(
            'shrink-0',
            !plain && 'border-t px-4',
            fill ? 'max-h-[25%] overflow-y-auto py-1.5' : 'py-3',
          )}
        >
          {legend}
        </div>
      ) : null}
    </>
  )
}

function ChartHeading({
  title,
  titleId,
  hideTitle,
  mode,
  subtitle,
  actions,
  expanded,
  onExpandedChange,
  loading,
}: Pick<
  ChartFrameProps,
  | 'title'
  | 'hideTitle'
  | 'mode'
  | 'subtitle'
  | 'actions'
  | 'expanded'
  | 'onExpandedChange'
  | 'loading'
> & { titleId: string }) {
  if (hideTitle)
    return (
      <SectionHeading as="h3" id={titleId} className="sr-only">
        {title}
      </SectionHeading>
    )

  return (
    <figcaption className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b px-4 py-3">
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex items-center gap-2">
          <SectionHeading
            as="h3"
            level="group"
            id={titleId}
            className="truncate"
          >
            {title}
          </SectionHeading>
          {mode === 'live' ? (
            <Badge variant="add" className="shrink-0">
              <Icon name="play" size={12} aria-hidden="true" />
              {t('data.chartFrame.live')}
            </Badge>
          ) : (
            <Badge variant="kind" className="shrink-0">
              <Icon name="archive" size={12} aria-hidden="true" />
              {t('data.chartFrame.snapshot')}
            </Badge>
          )}
        </div>
        {subtitle ? (
          <p className="mt-0.5 truncate text-caption text-fg-muted">
            {subtitle}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions}
        {onExpandedChange ? (
          <Button
            variant="quiet"
            size="icon"
            aria-label={
              expanded
                ? t('data.chartFrame.ariaContractChart')
                : t('data.chartFrame.ariaExpandChart')
            }
            title={
              expanded
                ? t('data.chartFrame.ariaContractChart')
                : t('data.chartFrame.ariaExpandChart')
            }
            disabled={loading}
            onClick={() => onExpandedChange(!expanded)}
          >
            {expanded ? <Icon name="minimize" /> : <Icon name="expand" />}
          </Button>
        ) : null}
      </div>
    </figcaption>
  )
}
