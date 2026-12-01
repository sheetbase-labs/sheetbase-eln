/**
 * The statuses of a workflow, grouped by what they mean. An editable list
 * lets a person rename, reorder, move and remove them; a read-only one just
 * shows what a kind follows.
 */
import { Dot } from '#/components/ui/status'
import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import { Input } from '#/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { t } from '#/copy'
import { statusesIn } from '#/lib/record-workflow-draft'
import type { DraftStatus, WorkflowDraft } from '#/lib/record-workflow-draft'
import { CATEGORY_TONES, STATUS_CATEGORIES } from '#/lib/record-workflows'
import type { StatusCategory } from '#/lib/record-workflows'

const categoryName = (category: StatusCategory) =>
  t(`features.recordWorkflows.editor.categories.${category}`)

const categoryHint = (category: StatusCategory) =>
  t(`features.recordWorkflows.editor.categoryHints.${category}`)

function tagFor(status: DraftStatus): string | null {
  if (status.isInitial) return t('features.recordWorkflows.editor.tags.start')

  if (status.setBy === 'review') {
    return t('features.recordWorkflows.editor.tags.review')
  }

  if (status.setBy === 'return') {
    return t('features.recordWorkflows.editor.tags.return')
  }

  if (status.setBy === 'approval') {
    return t('features.recordWorkflows.editor.tags.approval')
  }

  if (status.setBy === 'signature') {
    return t('features.recordWorkflows.editor.tags.signature')
  }

  return null
}

export function StatusList({
  draft,
  counts,
  editable,
  focusUid,
  onRename,
  onMove,
  onCategory,
  onStart,
  onRemove,
  onAdd,
}: {
  draft: WorkflowDraft
  /** Records per status key; undefined until counted. */
  counts: Record<string, number> | undefined
  editable: boolean
  /** A status just added, whose name takes focus. */
  focusUid: string | null
  onRename: (uid: string, label: string) => void
  onMove: (uid: string, by: -1 | 1) => void
  onCategory: (uid: string, category: StatusCategory) => void
  onStart: (uid: string) => void
  onRemove: (status: DraftStatus) => void
  onAdd: (category: StatusCategory) => void
}) {
  return (
    <div className="flex flex-col gap-5">
      {STATUS_CATEGORIES.map((category) => {
        const rows = statusesIn(draft, category)

        if (!editable && rows.length === 0) return null

        return (
          <div
            key={category}
            role="group"
            aria-label={categoryName(category)}
            className="flex flex-col gap-1"
          >
            <div className="flex items-baseline gap-2 pb-0.5">
              <span className="text-body font-medium text-fg">
                {categoryName(category)}
              </span>
              <span className="text-label text-fg-muted">
                {categoryHint(category)}
              </span>
            </div>
            {rows.map((status, index) => (
              <StatusRow
                key={status.uid}
                status={status}
                first={index === 0}
                last={index === rows.length - 1}
                category={category}
                count={status.key ? counts?.[status.key] : 0}
                editable={editable}
                autoFocus={focusUid === status.uid}
                onRename={onRename}
                onMove={onMove}
                onCategory={onCategory}
                onStart={onStart}
                onRemove={() => onRemove(status)}
              />
            ))}
            {editable ? (
              <div>
                <Button
                  size="sm"
                  variant="quiet"
                  icon="plus"
                  aria-label={t('features.recordWorkflows.editor.addStatus', {
                    category: categoryName(category),
                  })}
                  onClick={() => onAdd(category)}
                >
                  {t('features.recordWorkflows.editor.addShort')}
                </Button>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function StatusRow({
  status,
  first,
  last,
  category,
  count,
  editable,
  autoFocus,
  onRename,
  onMove,
  onCategory,
  onStart,
  onRemove,
}: {
  status: DraftStatus
  first: boolean
  last: boolean
  category: StatusCategory
  count: number | undefined
  editable: boolean
  autoFocus: boolean
  onRename: (uid: string, label: string) => void
  onMove: (uid: string, by: -1 | 1) => void
  onCategory: (uid: string, category: StatusCategory) => void
  onStart: (uid: string) => void
  onRemove: () => void
}) {
  const tag = tagFor(status)

  return (
    <div className="flex min-h-8 items-center gap-2.5 rounded-md px-1 hover:bg-surface-hover">
      <Dot tone={CATEGORY_TONES[category]} className="ml-1" />
      {editable ? (
        <Input
          aria-label={t('features.recordWorkflows.editor.statusName')}
          value={status.label}
          maxLength={60}
          autoFocus={autoFocus}
          className="h-7 w-56 max-md:w-full"
          onChange={(event) => onRename(status.uid, event.target.value)}
        />
      ) : (
        <span className="w-56 truncate text-body max-md:w-auto">
          {status.label}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-label text-fg-muted max-md:hidden">
        {tag}
      </span>
      {count ? (
        <span className="num text-label text-fg-muted">
          {t('features.recordWorkflows.editor.records', { count })}
        </span>
      ) : null}
      {editable ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton
                label={t('features.recordWorkflows.editor.statusMore', {
                  name: status.label,
                })}
                icon="more"
              />
            }
          />
          <DropdownMenuContent align="end" className="w-[220px]">
            <DropdownMenuItem
              icon="arrowUp"
              disabled={first}
              onClick={() => onMove(status.uid, -1)}
            >
              {t('features.recordWorkflows.editor.menu.up')}
            </DropdownMenuItem>
            <DropdownMenuItem
              icon="arrowDown"
              disabled={last}
              onClick={() => onMove(status.uid, 1)}
            >
              {t('features.recordWorkflows.editor.menu.down')}
            </DropdownMenuItem>
            {category === 'not_started' && !status.isInitial ? (
              <DropdownMenuItem onClick={() => onStart(status.uid)}>
                {t('features.recordWorkflows.editor.menu.start')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            {STATUS_CATEGORIES.filter((c) => c !== category).map((c) => (
              <DropdownMenuItem
                key={c}
                onClick={() => onCategory(status.uid, c)}
              >
                {t('features.recordWorkflows.editor.menu.moveTo', {
                  category: categoryName(c),
                })}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem danger icon="trash" onClick={onRemove}>
              {t('features.recordWorkflows.editor.menu.remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}
