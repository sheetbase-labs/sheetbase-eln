import { t } from '#/copy'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { Textarea } from '#/components/ui/textarea'
import { Icon } from '#/components/icons'
import { Notice } from '#/components/ui/alert'
import { createDataClient } from '#/lib/data-client'
import { readOnlyEntries } from './read-only-entries'
import {
  agentOperationLabel,
  agentOperationQueryKeys,
  fetchAgentOperationProposal,
} from '#/lib/agent-operations'
import type {
  AgentOperationProposal,
  AgentProposalStatus,
} from '#/lib/agent-operations'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'

const dataClient = createDataClient()

const PROPOSAL_ABSENT_MESSAGE = t(
  'notebook.pipelineOutputBlockProposal.noPipelineProposalIs',
)

const PROPOSAL_UNREADABLE_MESSAGE = t(
  'notebook.pipelineOutputBlockProposal.theLinkedPipelineProposal',
)

const STATUS_TONE: Record<AgentProposalStatus, Tone> = {
  pending: 'review',
  approved: 'progress',
  executing: 'progress',
  succeeded: 'ok',
  failed: 'bad',
  rejected: 'bad',
  cancelled: 'draft',
}

const STATUS_LABEL: Record<AgentProposalStatus, string> = {
  pending: t('notebook.pipelineOutputBlockProposal.awaitingADecision'),
  approved: t('notebook.pipelineOutputBlockProposal.approvedNotYetApplied'),
  executing: t('notebook.pipelineOutputBlockProposal.applying'),
  succeeded: t('notebook.pipelineOutputBlockProposal.applied'),
  failed: t('notebook.pipelineOutputBlockProposal.applicationFailed'),
  rejected: t('notebook.pipelineOutputBlockProposal.rejected'),
  cancelled: t('notebook.pipelineOutputBlockProposal.withdrawn'),
}

export function usePipelineProposalQuery(proposalId: string | null) {
  return useQuery({
    queryKey: agentOperationQueryKeys.proposal(proposalId ?? ''),
    queryFn: () => fetchAgentOperationProposal(dataClient, proposalId ?? ''),
    enabled: Boolean(proposalId),
  })
}

function ValuePreview({ value }: { value: unknown }) {
  const stringValue = z.string().safeParse(value)

  const text =
    value === undefined
      ? '—'
      : stringValue.success
        ? stringValue.data
        : JSON.stringify(value)

  return (
    <code className="text-fg-muted max-w-full overflow-hidden text-ellipsis whitespace-pre-wrap break-all font-mono text-caption">
      {text && text.length > 400 ? `${text.slice(0, 400)}…` : text}
    </code>
  )
}

function ComparePanel({
  proposal,
  runId,
  currentOutput,
}: {
  proposal: AgentOperationProposal
  runId?: string | null
  currentOutput?: string | null
}) {
  const changes = proposal.preview.changes

  return (
    <Card
      tone="plain"
      data-proposal-compare=""
      className="space-y-2 text-caption"
    >
      <p className="font-medium">
        {t('notebook.pipelineOutputBlockProposal.proposedChangeVsThe')}
      </p>
      <DescriptionList
        labelWidth={104}
        items={[
          [
            t('notebook.pipelineOutputBlockProposal.thisBlockNow'),
            currentOutput ??
              t('notebook.pipelineOutputBlockProposal.nothingLinkedYet'),
          ],
          [
            t('notebook.pipelineOutputBlockProposal.operation'),
            agentOperationLabel(proposal.operation_kind),
          ],
          [
            t('notebook.pipelineOutputBlockProposal.target'),
            proposal.preview.target.label || '—',
          ],
          [
            t('notebook.pipelineOutputBlockProposal.impact'),
            <>
              {proposal.impact.mutationClass} · {proposal.impact.affectedRows}{' '}
              row
              {proposal.impact.affectedRows === 1 ? '' : 's'}
              {proposal.impact.createsDraft
                ? t('notebook.pipelineOutputBlockProposal.createsADraft')
                : ''}
            </>,
          ],
        ]}
      />
      {changes.length ? (
        <ul className="space-y-1.5">
          {readOnlyEntries(changes, (change) => JSON.stringify(change)).map(
            ({ key, value: change }) => (
              <li key={key} className="space-y-0.5">
                <p className="font-mono text-caption">{change.path}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <ValuePreview value={change.before} />
                  <span aria-hidden="true">→</span>
                  <ValuePreview value={change.after} />
                </div>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="text-fg-muted">
          {t('notebook.pipelineOutputBlockProposal.theProposalDidNot')}
        </p>
      )}
      {runId ? (
        <Link
          to="/pipelines/runs/$runId"
          params={{ runId }}
          className="text-link inline-block underline-offset-2 hover:underline"
        >
          {t('notebook.pipelineOutputBlockProposal.openTheProducingRun')}
        </Link>
      ) : null}
    </Card>
  )
}

interface PipelineProposalBlockProps {
  proposal: AgentOperationProposal
  runId?: string | null

  currentOutput?: string | null

  readOnly?: boolean
  pending?: 'approve' | 'reject' | 'execute' | null
  error?: string | null
  onDecide?: (decision: 'approve' | 'reject', reason?: string | null) => void
  onExecute?: () => void
}

export function PipelineProposalBlock({
  proposal,
  runId,
  currentOutput,
  readOnly = false,
  pending = null,
  error = null,
  onDecide,
  onExecute,
}: PipelineProposalBlockProps) {
  const [showCompare, setShowCompare] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  const decidable = proposal.status === 'pending'
  const canDecide = !readOnly && decidable && Boolean(onDecide)

  const runLabel = runId ? runId.slice(0, 8) : null

  return (
    <div data-proposal-id={proposal.id} className="space-y-2">
      <Card
        padding="sm"
        role="status"
        className="flex flex-wrap items-center gap-2.5 bg-review-wash"
      >
        <Icon
          name="pipeline"
          size={16}
          className="text-review shrink-0"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 text-prose leading-5">
          <b className="font-semibold">
            {runLabel
              ? t('notebook.pipelineOutputBlockProposal.proposedFromRun', {
                  runLabel,
                })
              : t('notebook.pipelineOutputBlockProposal.proposedFromAnyRun')}
          </b>{' '}
          {proposal.summary}
          {decidable
            ? t('notebook.pipelineOutputBlockProposal.nothingHereChangesUntil')
            : ''}
        </span>
        <ProposalActions
          status={proposal.status}
          readOnly={readOnly}
          pending={pending}
          showCompare={showCompare}
          onCompare={() => setShowCompare((value) => !value)}
          onReject={() => setRejecting(true)}
          onDecide={onDecide}
          onExecute={onExecute}
        />
      </Card>

      <ProposalStatus proposal={proposal} />

      {readOnly && decidable ? (
        <p className="text-fg-muted text-caption">
          <Link
            to="/pipelines/agents"
            search={{ view: 'proposals', proposal: proposal.id }}
            className="text-link underline-offset-2 hover:underline"
          >
            {t('notebook.pipelineOutputBlockProposal.decideThisProposalIn')}
          </Link>
        </p>
      ) : null}

      {error ? (
        <Notice
          tone="bad"
          title={t('notebook.pipelineOutputBlockProposal.title')}
        >
          {error}
        </Notice>
      ) : null}

      {rejecting && canDecide ? (
        <Card tone="plain" className="space-y-2">
          <Field label={t('notebook.pipelineOutputBlockProposal.label')}>
            <Textarea
              aria-label={t('notebook.pipelineOutputBlockProposal.label')}
              rows={2}
              value={reason}
              placeholder={t(
                'notebook.pipelineOutputBlockProposal.placeholder',
              )}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={!reason.trim() || pending !== null}
              onClick={() => onDecide?.('reject', reason.trim())}
            >
              {t('notebook.pipelineOutputBlockProposal.rejectProposal')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => {
                setRejecting(false)
                setReason('')
              }}
            >
              {t('common.actions.cancel')}
            </Button>
          </div>
        </Card>
      ) : null}

      {showCompare ? (
        <ComparePanel
          proposal={proposal}
          runId={runId}
          currentOutput={currentOutput}
        />
      ) : null}
    </div>
  )
}

function ProposalStatus({ proposal }: { proposal: AgentOperationProposal }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-caption">
      <Status tone={STATUS_TONE[proposal.status]}>
        {STATUS_LABEL[proposal.status]}
      </Status>
      <span className="text-fg-muted">
        {agentOperationLabel(proposal.operation_kind)}
      </span>
      {proposal.status === 'rejected' && proposal.rejection_reason ? (
        <span className="text-fg-muted">
          {t('notebook.pipelineOutputBlockProposal.reasonRejectionReason', {
            rejection_reason: proposal.rejection_reason,
          })}
        </span>
      ) : null}
      {proposal.status === 'failed' && proposal.error_message ? (
        <span className="text-danger-text">{proposal.error_message}</span>
      ) : null}
    </div>
  )
}

function ProposalActions({
  status,
  readOnly,
  pending,
  showCompare,
  onCompare,
  onReject,
  onDecide,
  onExecute,
}: Pick<PipelineProposalBlockProps, 'onDecide' | 'onExecute'> & {
  status: AgentProposalStatus
  readOnly: boolean
  pending: PipelineProposalBlockProps['pending']
  showCompare: boolean
  onCompare: () => void
  onReject: () => void
}) {
  const canDecide = !readOnly && status === 'pending' && Boolean(onDecide)
  const canExecute = !readOnly && status === 'approved' && Boolean(onExecute)

  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-expanded={showCompare}
        onClick={onCompare}
      >
        {t('notebook.pipelineOutputBlockProposal.compare')}
      </Button>
      {canDecide ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="quiet"
            disabled={pending !== null}
            onClick={onReject}
          >
            {t('notebook.pipelineOutputBlockProposal.reject')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={pending !== null}
            onClick={() => onDecide?.('approve')}
          >
            {pending === 'approve'
              ? t('notebook.pipelineOutputBlockProposal.accepting')
              : t('notebook.pipelineOutputBlockProposal.accept')}
          </Button>
        </>
      ) : null}
      {canExecute ? (
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={pending !== null}
          onClick={() => onExecute?.()}
        >
          {pending === 'execute'
            ? t('notebook.pipelineOutputBlockProposal.applying')
            : t('notebook.pipelineOutputBlockProposal.applyChange')}
        </Button>
      ) : null}
    </div>
  )
}

export function PipelineProposalAbsent({ className }: { className?: string }) {
  return (
    <Card
      render={<p />}
      tone="plain"
      role="status"
      data-proposal-state="absent"
      className={
        className ?? 'border-dashed text-caption leading-5 text-fg-muted'
      }
    >
      {PROPOSAL_ABSENT_MESSAGE}
    </Card>
  )
}

export function PipelineProposalUnreadable({
  className,
}: {
  className?: string
}) {
  return (
    <Card
      render={<p />}
      tone="plain"
      role="status"
      data-proposal-state="unreadable"
      className={
        className ?? 'border-dashed text-caption leading-5 text-fg-muted'
      }
    >
      {PROPOSAL_UNREADABLE_MESSAGE}
    </Card>
  )
}
