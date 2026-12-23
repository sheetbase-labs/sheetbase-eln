import { Avatar, AvatarStack } from '#/components/ui/avatar'
import { t } from '#/copy'
import * as React from 'react'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Row, RowList } from '#/components/ui/row'
import { Icon } from '#/components/icons'
import { FileType } from '#/components/reui/file-type'
import { getFileType } from '#/components/reui/file-type-data'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { SectionHeading } from '#/components/ui/section-heading'

export function InspectorSectionStack({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn('space-y-4', className)}>{children}</div>
}

export function InspectorSection({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'border-t border-border pt-4 first:border-t-0 first:pt-0',
        className,
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <SectionHeading as="h3" level="small">
          {title}
        </SectionHeading>
        {action ? <div>{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

export interface FileItem {
  id: string
  name: string
  meta?: string

  size?: string

  mediaType?: string
  href?: string
}

function fileTypeFor(file: FileItem): string {
  const fromName = getFileType(file.name)

  if (fromName !== 'empty') return fromName

  return getFileType(file.mediaType ?? file.meta ?? '')
}

export function FileList({ items }: { items: FileItem[] }) {
  return (
    <RowList
      className="gap-0.5"
      empty={
        <EmptyHint>{t('notebook.inspectorSections.noAttachedFiles')}</EmptyHint>
      }
    >
      {items.map((f) => {
        return (
          <Row
            key={f.id}
            href={f.href}
            leading={
              <FileType
                type={fileTypeFor(f)}
                size="mini"
                className="shrink-0"
              />
            }
            title={f.name}
            trailing={
              f.size ? (
                <span className="text-micro tabular-nums text-fg-muted">
                  {f.size}
                </span>
              ) : null
            }
          />
        )
      })}
    </RowList>
  )
}

export type CheckState = 'pass' | 'fail' | 'pending' | 'warning'

export interface CheckItem {
  id: string
  label: string
  state: CheckState
  detail?: string
}

const checkBadge: Record<
  CheckState,
  { label: string; variant: 'add' | 'del' | 'kind' | 'chg' }
> = {
  pass: { label: t('notebook.inspectorSections.label'), variant: 'add' },
  fail: { label: t('common.states.failed'), variant: 'del' },
  pending: {
    label: t('notebook.inspectorSections.pendingLabel'),
    variant: 'kind',
  },
  warning: {
    label: t('notebook.inspectorSections.warningLabel'),
    variant: 'chg',
  },
}

export function CheckList({ items }: { items: CheckItem[] }) {
  return (
    <RowList
      className="gap-0.5"
      empty={<EmptyHint>{t('notebook.inspectorSections.noChecks')}</EmptyHint>}
    >
      {items.map((c) => {
        const badge = checkBadge[c.state]

        return (
          <Row
            key={c.id}
            title={c.label}
            trailing={
              <>
                {c.detail ? (
                  <span className="text-micro text-fg-muted">{c.detail}</span>
                ) : null}
                <Badge
                  variant={badge.variant}
                  className="px-1.5 py-0 text-micro"
                >
                  {badge.label}
                </Badge>
                <span className="sr-only">{c.state}</span>
              </>
            }
          />
        )
      })}
    </RowList>
  )
}

export interface ActivityItem {
  id: string
  actor: { name: string; initials?: string; userId?: string | null }
  action: string
  target?: string
  at: string
}

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  if (items.length === 0)
    return (
      <EmptyHint>{t('notebook.inspectorSections.noActivityYet')}</EmptyHint>
    )

  return (
    <ol className="space-y-3">
      {items.map((a) => (
        <li key={a.id} className="flex gap-2.5">
          <Avatar
            name={a.actor.name}
            userId={a.actor.userId}
            initials={(
              a.actor.initials ?? a.actor.name.slice(0, 2)
            ).toUpperCase()}
            className="mt-0.5 size-6 bg-primary/15 text-caption text-primary-text"
          />
          <div className="min-w-0 flex-1">
            <p className="text-caption leading-5 text-fg">
              <span className="font-medium">{a.actor.name}</span>{' '}
              <span className="text-fg-muted">{a.action}</span>
              {a.target ? (
                <>
                  {' '}
                  <span className="font-medium">{a.target}</span>
                </>
              ) : null}
            </p>
            <p className="text-caption text-fg-muted">{a.at}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

export interface CommentItem {
  id: string
  author: { name: string; initials?: string; userId?: string | null }
  body: string
  at: string
}

export function CommentList({ items }: { items: CommentItem[] }) {
  if (items.length === 0)
    return <EmptyHint>{t('notebook.inspectorSections.noComments')}</EmptyHint>

  return (
    <ul className="space-y-3">
      {items.map((c) => (
        <li key={c.id} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <Avatar
                name={c.author.name}
                userId={c.author.userId}
                initials={(
                  c.author.initials ?? c.author.name.slice(0, 2)
                ).toUpperCase()}
                className="size-5 bg-primary/15 text-caption text-primary-text"
              />
              <span className="text-caption font-medium">{c.author.name}</span>
            </span>
            <span className="text-caption text-fg-muted">{c.at}</span>
          </div>
          <p className="break-words text-caption leading-5 text-fg">{c.body}</p>
        </li>
      ))}
    </ul>
  )
}

export function EmptyHint({ children }: { children: React.ReactNode }) {
  return <p className="py-1 text-caption text-fg-muted">{children}</p>
}

export function ContributorAvatars({
  contributors,
  max = 4,
  size = 'sm',
}: {
  contributors: { id: string; name: string; initials?: string }[]
  max?: number
  size?: 'sm' | 'md'
}) {
  return (
    <AvatarStack
      people={contributors.map((c) => ({
        id: c.id,
        userId: c.id,
        name: c.name,
        initials: c.initials,
      }))}
      max={max}
      size={size}
      label={contributors.map((c) => c.name).join(', ')}
    />
  )
}

export function TagPills({
  tags,
  onAdd,
}: {
  tags: string[]
  onAdd?: () => void
}) {
  if (tags.length === 0 && !onAdd) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <Badge key={tag} variant="kind" className="px-2 py-0 text-micro">
          {tag}
        </Badge>
      ))}
      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          className="flex size-4 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg"
          aria-label={t('notebook.inspectorSections.ariaLabel')}
        >
          <Icon name="plus" size={12} />
        </button>
      ) : null}
    </div>
  )
}

export interface LinkToItem {
  label: string
  count: number
  icon?: IconName
  onClick?: () => void
}

export function LinkToPills({ items }: { items: LinkToItem[] }) {
  if (items.length === 0)
    return (
      <EmptyHint>{t('notebook.inspectorSections.noLinkedRecords')}</EmptyHint>
    )

  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => {
        const iconName = item.icon ?? 'link'

        return (
          <Button
            key={item.label}
            type="button"
            size="sm"
            variant="secondary"
            onClick={item.onClick}
          >
            <Icon
              name={iconName}
              size={12}
              className="text-fg-muted"
              aria-hidden="true"
            />
            {item.label}
            {item.count > 0 ? (
              <span className="num font-normal text-fg-muted">
                {item.count}
              </span>
            ) : null}
          </Button>
        )
      })}
    </div>
  )
}

export function AddPropertyLink({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-caption font-medium text-primary-text hover:underline"
    >
      <Icon name="plus" size={12} />
      {t('notebook.inspectorSections.addProperty')}
    </button>
  )
}
