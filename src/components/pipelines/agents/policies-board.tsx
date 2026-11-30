import { PickerSelect } from '#/components/record-picker/entity-picker'
import { useEffect, useState } from 'react'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { Notice } from '#/components/ui/alert'
import { Select } from '#/components/ui/select'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import {
  POLICY_COLUMNS,
  POLICY_MODES,
  policyModeLabel,
  revisionTitle,
  shortStamp,
} from '#/lib/agent-registry'
import type {
  AgentDefinition,
  AgentPolicy,
  AgentPolicyRevision,
  PolicyMode,
} from '#/lib/agent-registry'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import { cn } from '#/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

/**
 * The Agents Policies board: for each workflow, what it may do on its own, with
 * the numbered revisions of that policy beside it. The policy is controlled
 * configuration, so a change needs a reason and an e-signature.
 */

const MODE_ICON: Record<PolicyMode, IconName> = {
  never: 'x',
  allowed: 'check',
  needs_approval: 'user',
  needs_signature: 'lock',
}

function ModeCell({ mode }: { mode: PolicyMode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5',
        mode === 'never' && 'text-fg-muted',
      )}
    >
      <Icon
        name={MODE_ICON[mode]}
        size={13}
        className={mode === 'allowed' ? 'text-success-text' : undefined}
      />
      {policyModeLabel(mode)}
    </span>
  )
}

export function AgentPoliciesBoard({
  definitions,
  revisions,
  initialDefinitionId,
  canChange,
  onChange,
  nameOf,
  projectName,
  pending,
  error,
}: {
  definitions: AgentDefinition[]
  revisions: AgentPolicyRevision[]
  /** Open the change dialog on this workflow (from "Edit policy"). */
  initialDefinitionId?: string | null
  canChange: boolean
  onChange: (input: {
    definition: AgentDefinition
    policy: AgentPolicy
    changeRef: string | null
    reason: string
    meaning: string
  }) => Promise<AgentPolicyRevision>
  nameOf: (userId: string | null) => string | null
  projectName: (projectId: string) => string
  pending: boolean
  error?: string | null
}) {
  const [dialogFor, setDialogFor] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [previousInitialId, setPreviousInitialId] = useState<string | null>()
  const [previousCanChange, setPreviousCanChange] = useState<boolean>()

  if (
    previousInitialId !== initialDefinitionId ||
    previousCanChange !== canChange
  ) {
    setPreviousInitialId(initialDefinitionId)
    setPreviousCanChange(canChange)

    if (initialDefinitionId && canChange) {
      setDialogFor(initialDefinitionId)
      setOpen(true)
    }
  }

  const latest = revisions.at(0)

  if (definitions.length === 0) {
    return (
      <EmptyState
        icon="lock"
        title={t('data.policiesBoard.policiesYet')}
        description={t('data.policiesBoard.eachWorkflowHasPolicy')}
      />
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-muted px-4 py-2 text-label md:px-6">
          <span className="min-w-0">
            {latest ? (
              <>
                <span className="font-medium">
                  {t('data.policiesBoard.revision')}
                </span>
                <span className="num font-medium">{latest.revision}</span>
                <span className="text-fg-muted">
                  {t('data.policiesBoard.changedBy', {
                    name:
                      nameOf(latest.changed_by_user_id) ??
                      t('data.policiesBoard.aColleague'),
                    when: formatNotebookDateTime(latest.changed_at),
                    reason: latest.change_ref
                      ? `${latest.change_ref}: ${latest.reason}`
                      : latest.reason,
                  })}
                </span>
              </>
            ) : (
              <span className="text-fg-muted">
                {t('data.policiesBoard.changesRecordedYet')}
              </span>
            )}
          </span>
          <Button
            icon="edit"
            disabled={!canChange}
            title={
              canChange
                ? undefined
                : t('data.policiesBoard.workspaceAdminsQaChange')
            }
            onClick={() => {
              setDialogFor(definitions[0]?.id ?? null)
              setOpen(true)
            }}
          >
            {t('data.policiesBoard.changePolicy')}
          </Button>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">
                {t('data.policiesBoard.workflow')}
              </TableHead>
              {POLICY_COLUMNS.map((column) => (
                <TableHead
                  key={column.key}
                  scope="col"
                  className="max-md:hidden"
                >
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {definitions.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="min-w-[200px] whitespace-normal">
                  <span className="font-mono text-label text-fg-muted">
                    {d.display_id}
                  </span>{' '}
                  <span className="font-medium">{d.name}</span>
                  <span className="block max-w-[260px] truncate text-label text-fg-muted">
                    {d.project_ids.length
                      ? d.project_ids.map(projectName).join(', ')
                      : t('data.policiesBoard.allProjects')}
                  </span>
                </TableCell>
                {POLICY_COLUMNS.map((column) => (
                  <TableCell
                    key={column.key}
                    className="whitespace-normal max-md:hidden"
                  >
                    <ModeCell mode={d.policy[column.key]} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-4 text-label md:grid-cols-4 md:px-6">
          {POLICY_MODES.map((m) => (
            <div key={m.mode} className="flex flex-col gap-0.5">
              <dt>
                <ModeCell mode={m.mode} />
              </dt>
              <dd className="m-0 text-fg-muted">{m.help}</dd>
            </div>
          ))}
        </dl>
      </div>

      <aside
        aria-label={t('data.policiesBoard.ariaAboutThesePolicies')}
        className="flex w-[300px] shrink-0 flex-col gap-4 overflow-auto border-l border-border bg-surface px-4 py-3 max-lg:hidden"
      >
        <section>
          <h2 className="m-0 mb-1 text-body font-semibold">
            {t('data.policiesBoard.ariaAboutThesePolicies')}
          </h2>
          <p className="m-0 text-label text-fg-muted">
            {t('data.policiesBoard.eachCellSaysWhat')}
          </p>
        </section>
        <section>
          <h2 className="m-0 mb-1.5 text-body font-semibold">
            {t('data.policiesBoard.changes')}
          </h2>
          {revisions.length ? (
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-label">
              {revisions.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">
                      {revisionTitle(r, nameOf)}
                    </span>
                    <span className="num shrink-0 text-fg-muted">
                      {shortStamp(r.changed_at)}
                    </span>
                  </div>
                  <div className="text-fg-muted">
                    {r.summary}
                    {r.change_ref ? ` · ${r.change_ref}` : ''}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <Muted>{t('data.policiesBoard.changesYet')}</Muted>
          )}
          <p className="m-0 mt-2 text-label text-fg-muted">
            {t('data.policiesBoard.fullDetailSignaturesAudit')}
          </p>
        </section>
        <section>
          <h2 className="m-0 mb-1 text-body font-semibold">
            {t('data.policiesBoard.whoChangeThem')}
          </h2>
          <p className="m-0 text-label text-fg-muted">
            {t('data.policiesBoard.workspaceAdminsQaOwners')}
          </p>
        </section>
      </aside>

      {open ? (
        <ChangePolicyDialog
          definitions={definitions}
          initialId={dialogFor}
          pending={pending}
          error={error}
          onClose={() => setOpen(false)}
          onSubmit={async (input) => {
            await onChange(input)
            setOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

function ChangePolicyDialog({
  definitions,
  initialId,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  definitions: AgentDefinition[]
  initialId: string | null
  pending: boolean
  error?: string | null
  onClose: () => void
  onSubmit: (input: {
    definition: AgentDefinition
    policy: AgentPolicy
    changeRef: string | null
    reason: string
    meaning: string
  }) => Promise<void>
}) {
  const first = definitions.find((d) => d.id === initialId) ?? definitions[0]
  const [definitionId, setDefinitionId] = useState(first.id)
  const definition = definitions.find((d) => d.id === definitionId) ?? first

  const [policy, setPolicy] = useState<AgentPolicy>(definition.policy)
  const [changeRef, setChangeRef] = useState('')
  const [reason, setReason] = useState('')

  const [meaning, setMeaning] = useState(() =>
    t('data.policiesBoard.iApproveChange'),
  )

  useEffect(() => setPolicy(definition.policy), [definition])

  const changed = POLICY_COLUMNS.some(
    (c) => policy[c.key] !== definition.policy[c.key],
  )

  const valid = changed && reason.trim() && meaning.trim()

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader
          title={t('data.policiesBoard.changePolicy')}
          description={t('data.policiesBoard.signedNumberedChangeApplies')}
        />
        <DialogBody>
          <Field label={t('data.policiesBoard.workflow')}>
            <PickerSelect
              noun="workflow"
              value={definitionId}
              onChange={(id) => setDefinitionId(id)}
              options={definitions.map((d) => ({
                id: d.id,
                identifier: d.display_id,
                label: d.name,
              }))}
            />
          </Field>
          <div className="grid gap-2 sm:grid-cols-2">
            {POLICY_COLUMNS.map((column) => (
              <Field key={column.key} label={column.label}>
                <Select
                  value={policy[column.key]}
                  onChange={(e) => {
                    const mode = POLICY_MODES.find(
                      (m) => m.mode === e.target.value,
                    )?.mode

                    if (mode) setPolicy({ ...policy, [column.key]: mode })
                  }}
                >
                  {POLICY_MODES.map((m) => (
                    <option key={m.mode} value={m.mode}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <Field
            label={t('data.policiesBoard.changeReference')}
            hint={t('data.policiesBoard.changeControlNumberIf')}
          >
            <Input
              value={changeRef}
              onChange={(e) => setChangeRef(e.target.value)}
              placeholder={t('data.policiesBoard.placeholderCc0232')}
            />
          </Field>
          <Field label={t('data.policiesBoard.reasonChange')} required>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field
            label={t('data.policiesBoard.signatureMeaning')}
            required
            hint={t('data.policiesBoard.mustHaveCertifiedElectronic')}
          >
            <Input
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
            />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>{t('common.actions.cancel')}</Button>
          <Button
            variant="primary"
            disabled={!valid || pending}
            onClick={() =>
              void onSubmit({
                definition,
                policy,
                changeRef: changeRef.trim() || null,
                reason: reason.trim(),
                meaning: meaning.trim(),
              })
            }
          >
            {t('data.policiesBoard.signChangePolicy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
