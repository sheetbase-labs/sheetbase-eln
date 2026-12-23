import * as React from 'react'

import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { Badge } from '#/components/ui/badge'
import { Icon } from '#/components/icons'
import { describeProvenance } from '#/lib/representations'
import type { RepresentationHandle } from '#/lib/representations'
import { SectionHeading } from '#/components/ui/section-heading'

export interface RepresentationFrameProps {
  title: string
  handle: RepresentationHandle
  /** The source's own name. Without it the frame never shows an id fragment. */
  sourceName?: string
  loading?: boolean

  error?: string | null
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}

export function RepresentationFrame({
  title,
  handle,
  sourceName,
  loading = false,
  error = null,
  actions,
  children,
  className,
}: RepresentationFrameProps) {
  const frozen = handle.provenance.frozen

  const summary = describeProvenance(
    handle.config.kind,
    handle.source,
    handle.config,
    frozen,
    sourceName ?? t('data.representationFrame.sourceFallback'),
  )

  const titleId = React.useId()

  const versionLine =
    frozen && handle.source.versionId
      ? t('data.representationFrame.datasetVersion', {
          slice: handle.source.versionId.slice(0, 8),
        })
      : null

  return (
    <figure
      className={cn('rounded-lg border bg-surface shadow-xs', className)}
      aria-labelledby={titleId}
    >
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
            {frozen ? (
              <Badge variant="kind" className="shrink-0">
                <Icon name="archive" size={12} aria-hidden="true" />
                {t('data.representationFrame.snapshot')}
              </Badge>
            ) : (
              <Badge variant="add" className="shrink-0">
                <Icon name="play" size={12} aria-hidden="true" />
                {t('data.representationFrame.live')}
              </Badge>
            )}
          </div>
          {versionLine ? (
            <p className="mt-0.5 truncate text-caption text-fg-muted">
              {versionLine}
            </p>
          ) : null}
          <p className="mt-0.5 truncate text-caption text-fg-muted">
            {[
              summary,
              handle.readOnly ? null : t('data.representationFrame.editable'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-0.5">{actions}</div>
        ) : null}
      </figcaption>

      <div className="p-4">
        {loading ? (
          <p className="text-prose text-fg-muted" aria-busy="true">
            {t('data.representationFrame.loadingRepresentation')}
          </p>
        ) : error ? (
          <p
            role="alert"
            className="flex items-start gap-2 text-prose text-danger-text"
          >
            <Icon
              name="warn"
              size={16}
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            {error}
          </p>
        ) : (
          children
        )}
      </div>
    </figure>
  )
}
