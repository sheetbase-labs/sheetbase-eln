import { t } from '#/copy'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { BoardRow } from '#/features/pipelines/board/board'

export function StepRow({
  icon,
  kind,
  summary,
  detail,
  rows,
  rowsWarn,
  status,
  expanded,
  problem,
  label,
  onSelect,
  menu,
}: {
  icon: IconName
  kind: string
  summary: string

  detail?: string
  rows?: string
  rowsWarn?: boolean
  status?: React.ReactNode
  expanded?: boolean
  problem?: string
  label: string
  onSelect?: () => void
  menu?: React.ReactNode
}) {
  return (
    <BoardRow
      icon={icon}
      kind={kind}
      summary={summary}
      summaryTitle={summary}
      detail={detail}
      rows={rows}
      rowsWarn={rowsWarn}
      status={
        problem ? (
          <span className="text-danger-text" title={problem}>
            {t('data.stepList.needsAttention')}
          </span>
        ) : (
          status
        )
      }
      expanded={expanded}
      label={onSelect ? label : undefined}
      onSelect={onSelect}
      menu={menu}
    />
  )
}

export function StepMenu({
  label,
  index,
  count,
  convertible,
  onMove,
  onDuplicate,
  onRemove,
  onConvert,
}: {
  label: string
  index: number
  count: number
  convertible: boolean
  onMove: (by: -1 | 1) => void
  onDuplicate: () => void
  onRemove: () => void
  onConvert: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className="more focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon name="more" size={14} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          icon="arrowUp"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          {t('data.stepList.moveUp')}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon="arrowDown"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          {t('data.stepList.moveDown')}
        </DropdownMenuItem>
        <DropdownMenuItem icon="copy" onClick={onDuplicate}>
          {t('data.stepList.duplicateStep')}
        </DropdownMenuItem>
        {convertible ? (
          <DropdownMenuItem icon="code" onClick={onConvert}>
            {t('data.stepList.editAsSql')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem icon="trash" danger onClick={onRemove}>
          {t('data.stepList.removeStep')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
