import { t } from '#/copy'
import { BoardButton } from '#/features/pipelines/board/board'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { MAX_STEPS } from '#/lib/pipelines/config'
import type { PipelineStepKind } from '#/lib/pipelines/config'
import { ADD_GROUPS, KIND_META } from './kinds'

export function AddStepMenu({
  count,
  onAdd,
  onChooseFile,
}: {
  count: number
  onAdd: (kind: PipelineStepKind) => void
  onChooseFile?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <BoardButton
            size="sm"
            icon="plus"
            disabled={count >= MAX_STEPS}
            aria-haspopup="menu"
          />
        }
      >
        {t('data.stepList.addStep')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[252px]">
        {ADD_GROUPS.map((group) => (
          <DropdownMenuGroup key={group.label}>
            <DropdownMenuLabel className="pt-[7px]">
              {group.label}
            </DropdownMenuLabel>
            {group.kinds.map((kind) => (
              <DropdownMenuItem
                key={kind}
                className="h-[27px]"
                icon={KIND_META[kind].icon}
                onClick={() => onAdd(kind)}
              >
                <span className="flex w-full min-w-0 items-baseline gap-2">
                  <span className="shrink-0">{KIND_META[kind].label}</span>
                  <span className="min-w-0 flex-1 truncate text-right text-caption text-fg-muted">
                    {KIND_META[kind].hint}
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
        {onChooseFile ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="h-[27px]"
              icon="upload"
              onClick={onChooseFile}
            >
              {t('data.stepList.fromFile')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
