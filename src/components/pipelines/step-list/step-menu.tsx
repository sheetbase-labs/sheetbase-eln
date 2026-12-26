import { t } from '#/copy'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { BoardButton } from '#/features/pipelines/board/board'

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
        render={
          <BoardButton size="sm" iconOnly icon="more" aria-label={label} />
        }
      />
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
