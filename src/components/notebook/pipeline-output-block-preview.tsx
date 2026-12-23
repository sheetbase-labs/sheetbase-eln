import { t } from '#/copy'
import { Link } from '@tanstack/react-router'
import { Icon } from '#/components/icons'

import { Badge } from '#/components/ui/badge'
import { pipelineOutputPayload } from './pipeline-output-payload'
import {
  PipelineProposalAbsent,
  PipelineProposalBlock,
  PipelineProposalUnreadable,
  usePipelineProposalQuery,
} from './pipeline-output-block-proposal'
import { Card } from '#/components/ui/card'

export function PipelineOutputBlockPreview({ payload }: { payload: unknown }) {
  const parsed = pipelineOutputPayload.safeParse(payload)
  const obj = parsed.success ? parsed.data : null

  if (!obj) return null
  const { runId, datasetId, datasetVersionId, label } = obj

  const currentOutput = runId
    ? label
      ? t('notebook.pipelineOutputBlockPreview.runWithLabel', {
          id: runId.slice(0, 8),
          label,
        })
      : t('notebook.pipelineOutputBlockPreview.run', { id: runId.slice(0, 8) })
    : null

  const proposalSection = (
    <LinkedProposalPreview
      proposalId={obj.proposalId ?? null}
      runId={runId}
      currentOutput={currentOutput}
    />
  )

  if (!runId) {
    return (
      <div className="space-y-2">
        <Card
          tone="plain"
          className="flex items-center gap-2 text-prose text-fg-muted"
        >
          <Icon name="pipeline" className="size-4" aria-hidden="true" />
          {t('notebook.pipelineOutputBlockPreview.attachAPipelineRun')}
        </Card>
        {proposalSection}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <Card tone="plain" className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon
            name="pipeline"
            className="text-primary size-4 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="truncate text-prose font-medium">
              {label ??
                t('notebook.pipelineOutputBlockPreview.pipelineRunOutput')}
            </p>
            <p className="text-fg-muted font-mono text-caption">
              run {runId.slice(0, 8)}
              {datasetVersionId
                ? t(
                    'notebook.pipelineOutputBlockPreview.datasetVersionDatasetversionid',
                    { datasetVersionId: datasetVersionId.slice(0, 8) },
                  )
                : ''}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="kind">
            {t('notebook.pipelineOutputBlockPreview.pipeline')}
          </Badge>
          <Link
            to="/pipelines/runs/$runId"
            params={{ runId }}
            className="text-primary-text text-caption underline-offset-2 hover:underline"
          >
            {t('notebook.pipelineOutputBlockPreview.inspectRun')}
          </Link>
          {datasetId ? (
            <Link
              to="/datasets/$datasetId"
              params={{ datasetId }}
              className="text-fg-muted text-caption underline-offset-2 hover:underline"
            >
              {t('notebook.pipelineOutputBlockPreview.outputDataset')}
            </Link>
          ) : null}
        </div>
      </Card>
      {proposalSection}
    </div>
  )
}

function LinkedProposalPreview({
  proposalId,
  runId,
  currentOutput,
}: {
  proposalId: string | null
  runId: string | undefined
  currentOutput: string | null
}) {
  const proposalQuery = usePipelineProposalQuery(proposalId)
  const proposal = proposalQuery.data

  if (proposal)
    return (
      <PipelineProposalBlock
        proposal={proposal}
        runId={runId ?? proposal.preview.target.id}
        currentOutput={currentOutput}
        readOnly
      />
    )

  if (!proposalId) return <PipelineProposalAbsent />

  if (proposalQuery.isPending)
    return (
      <p className="text-fg-muted text-caption" role="status">
        {t('notebook.pipelineOutputBlockPreview.loadingTheLinkedProposal')}
      </p>
    )

  return <PipelineProposalUnreadable />
}
