import { Fragment } from 'react'
import type { JSONType } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { Avatar } from '#/components/ui/avatar'
import { SectionHeading } from '#/components/ui/section-heading'
import { BoardSegmented } from '#/features/pipelines/board/board'
import { toast } from '#/components/ui/sonner'
import {
  AGENT_ACTIONS,
  agentActionKeys,
  agentActionLevelsFor,
  fetchAgentActionPolicies,
  resolveAgentActionLevel,
  setAgentActionPolicy,
} from '#/lib/agent-action-policy'
import type { AgentActionLevel } from '#/lib/agent-action-policy'
import { notebookDataClient } from '#/lib/notebook-data'
import { PIPELINE_ACTIONS } from '#/lib/pipelines/actions'

import { PublishingNote } from './publishing-note'
import { usedActionOperations } from './run-scope'
import type { ScopeLine } from './run-scope'
import './starts-board.css'

const ALWAYS_NEVER = [
  'sign',
  'submit',
  'approve',
  'amend',
  'lock',
  'delete',
] as const

const POLICY_ACTIONS = PIPELINE_ACTIONS.flatMap((action) => {
  const entry = AGENT_ACTIONS.find(
    (candidate) =>
      candidate.key === action.operation || candidate.key === action.rpc,
  )

  return entry
    ? [
        {
          key: entry.key,
          label: action.label,
          operations: [action.operation, action.rpc],
        },
      ]
    : []
})

export function StartsAside({
  workspaceId,
  pipelineId,
  displayId,
  owner,
  scope,
  configuration,
  publishWaiting,
}: {
  workspaceId: string
  pipelineId: string
  displayId: string
  owner: string | null

  scope: ScopeLine[]

  configuration: Record<string, JSONType> | null | undefined

  publishWaiting: boolean
}) {
  const queryClient = useQueryClient()

  const policies = useQuery({
    queryKey: agentActionKeys.policies,
    queryFn: () => fetchAgentActionPolicies(notebookDataClient),
  })

  const save = useMutation({
    mutationFn: (input: { actionKey: string; level: AgentActionLevel }) =>
      setAgentActionPolicy(notebookDataClient, { workspaceId, ...input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: agentActionKeys.policies })
      toast(t('features.pipelineStarts.aside.saved'))
    },
    onError: () => toast(t('features.pipelineStarts.aside.saveFailed')),
  })

  const rows = policies.data ?? []
  const used = usedActionOperations(configuration)

  const shown = POLICY_ACTIONS.filter((action) =>
    action.operations.some((operation) => used.has(operation)),
  )

  return (
    <aside
      className="pb-insp"
      aria-label={t('features.pipelineStarts.aside.label')}
    >
      <section>
        <SectionHeading as="h3" level="small" className="mb-1.5">
          {t('features.pipelineStarts.aside.runsAs')}
        </SectionHeading>
        <div className="who">
          <Avatar initials="PL" size="sm" />
          <div>
            <div style={{ fontWeight: 600 }}>
              {t('features.pipelineStarts.aside.identity', { id: displayId })}
            </div>
            <div className="muted">
              {owner
                ? `${t('features.pipelineStarts.aside.identityBody')} · ${owner}`
                : t('features.pipelineStarts.aside.identityBody')}
            </div>
          </div>
        </div>
        {scope.length > 0 ? (
          <div className="perm">
            {scope.map((line) => (
              <span key={line.text}>
                <Icon name={line.icon} size={12} />
                {line.text}
              </span>
            ))}
          </div>
        ) : null}
        <div className="note">
          {t('features.pipelineStarts.aside.runsAsBody')}
        </div>
      </section>

      <section>
        <SectionHeading as="h3" level="small" className="mb-1.5">
          {t('features.pipelineStarts.aside.policies')}
        </SectionHeading>
        {shown.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>
            {t('features.pipelineStarts.aside.noPolicies')}
          </div>
        ) : (
          <div className="pol">
            {shown.map((action) => (
              <Fragment key={action.key}>
                <span>{action.label}</span>
                <BoardSegmented
                  label={t('features.pipelineStarts.aside.levelFor', {
                    action: action.label,
                  })}
                  value={resolveAgentActionLevel(rows, action.key)}
                  options={agentActionLevelsFor(action.key).map((level) => ({
                    value: level,
                    label: t(`features.pipelineStarts.aside.levels.${level}`),
                  }))}
                  onChange={(value) => {
                    const level = agentActionLevelsFor(action.key).find(
                      (candidate) => candidate === value,
                    )

                    if (level && !save.isPending)
                      save.mutate({ actionKey: action.key, level })
                  }}
                />
              </Fragment>
            ))}
          </div>
        )}
        <div className="note">
          {t('features.pipelineStarts.aside.policiesHint')}
        </div>
      </section>

      <section>
        <SectionHeading as="h3" level="small" className="mb-1.5">
          {t('features.pipelineStarts.aside.alwaysNever')}
        </SectionHeading>
        <div className="nv">
          {ALWAYS_NEVER.map((key) => (
            <span key={key}>
              <Icon name="lock" size={12} />
              {t(`features.pipelineStarts.aside.never.${key}`)}
            </span>
          ))}
        </div>
        <div className="note">
          {t('features.pipelineStarts.aside.neverBody')}
        </div>
      </section>

      <PublishingNote pipelineId={pipelineId} waiting={publishWaiting} />
    </aside>
  )
}
