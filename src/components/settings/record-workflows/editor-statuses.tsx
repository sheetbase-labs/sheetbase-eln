/** The statuses of a workflow and the starting points a kind can be given. */
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Section } from '#/components/ui/layout'
import { t } from '#/copy'
import {
  addStatus,
  renameStatus,
  setCategory,
  shiftStatus,
  startAt,
} from '#/lib/record-workflow-draft'
import type {
  DraftProblem,
  DraftStatus,
  DraftWords,
  WorkflowDraft,
} from '#/lib/record-workflow-draft'
import type { StatusCategory } from '#/lib/record-workflows'
import { StatusList } from './status-list'

export function StatusesSection({
  draft: shown,
  counts,
  kind,
  canManage,
  focusUid,
  problems,
  newStatusName,
  onChange: change,
  onRemove,
  onFocus,
  onChangePreset,
  onUseDefault,
}: {
  draft: WorkflowDraft
  counts: Record<string, number> | undefined
  kind: string | null
  canManage: boolean
  focusUid: string | null
  problems: DraftProblem[]
  newStatusName: DraftWords['newStatus']
  onChange: (next: WorkflowDraft) => void
  onRemove: (status: DraftStatus) => void
  onFocus: (uid: string) => void
  onChangePreset: () => void
  onUseDefault: () => void
}) {
  return (
    <Section
      title={t('features.recordWorkflows.editor.statusesTitle')}
      description={t('features.recordWorkflows.editor.statusesHint')}
      action={
        canManage ? (
          <>
            <Button size="sm" onClick={onChangePreset}>
              {t('features.recordWorkflows.editor.changePreset')}
            </Button>
            {kind ? (
              <Button size="sm" onClick={onUseDefault}>
                {t('features.recordWorkflows.editor.useDefault')}
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      <StatusList
        draft={shown}
        counts={counts}
        editable={canManage}
        focusUid={focusUid}
        onRename={(uid, label) => change(renameStatus(shown, uid, label))}
        onMove={(uid, by) => change(shiftStatus(shown, uid, by))}
        onCategory={(uid, category) =>
          change(setCategory(shown, uid, category))
        }
        onStart={(uid) => change(startAt(shown, uid))}
        onRemove={onRemove}
        onAdd={(category: StatusCategory) => {
          const added = addStatus(shown, category, newStatusName)

          onFocus(added.uid)
          change(added.draft)
        }}
      />
      {problems.length > 0 ? (
        <Notice tone="warn" className="mt-3">
          {t('features.recordWorkflows.editor.notSaved', {
            problem: t(
              `features.recordWorkflows.editor.problems.${problems[0]}`,
            ),
          })}
        </Notice>
      ) : null}
    </Section>
  )
}

export function StartSection({
  draft: shown,
  counts,
  kind,
  kindLabel,
  hasDefault,
  canManage,
  onStart,
}: {
  draft: WorkflowDraft | null
  counts: Record<string, number> | undefined
  kind: string | null
  kindLabel: string
  hasDefault: boolean
  canManage: boolean
  onStart: () => void
}) {
  return (
    <Section
      title={t('features.recordWorkflows.editor.startTitle')}
      description={
        kind
          ? t('features.recordWorkflows.editor.startHint', {
              kind: kindLabel,
              follows: hasDefault
                ? t('features.recordWorkflows.editor.follows.workspace')
                : t('features.recordWorkflows.editor.follows.built_in'),
            })
          : t('features.recordWorkflows.editor.startHintDefault')
      }
      action={
        canManage ? (
          <Button size="sm" variant="primary" onClick={onStart}>
            {kind
              ? t('features.recordWorkflows.editor.startAction')
              : t('features.recordWorkflows.editor.startDefaultAction')}
          </Button>
        ) : null
      }
    >
      {shown ? (
        <StatusList
          draft={shown}
          counts={counts}
          editable={false}
          focusUid={null}
          onRename={() => undefined}
          onMove={() => undefined}
          onCategory={() => undefined}
          onStart={() => undefined}
          onRemove={() => undefined}
          onAdd={() => undefined}
        />
      ) : null}
    </Section>
  )
}
