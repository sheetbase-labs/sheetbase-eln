import type { WorkItem } from './data'

export type WorkItemLink =
  | { to: '/inbox' }
  | {
      to: '/review/$revisionId'
      params: { revisionId: string }
      search?: { signatureMeaning: 'witnessed' | 'reviewed-and-approved' }
    }
  | { to: '/records/$recordId'; params: { recordId: string } }
  | { to: '/projects/$projectId'; params: { projectId: string } }
  | { to: '/samples/$sampleId'; params: { sampleId: string } }
  | { to: '/instruments/$instrumentId'; params: { instrumentId: string } }
  | { to: '/settings/workspace/access' }
  | { to: '/settings/workspace/members' }
  | { to: '/settings/account/signature' }
  | {
      to: '/pipelines/agents'
      search: { view: 'proposals' | 'actions'; proposal?: string }
    }
  | { to: '/settings/account/watchers' }
  | {
      to: '/settings/workspace/integrations/$connectorId'
      params: { connectorId: string }
    }
  | {
      to: '/settings/lab/instruments'
      search: { fileId: string; versionId: string | undefined }
    }
  | { to: '/pipelines'; search: { q: string | undefined } }
  | { to: '/materials'; search?: { tab: 'orders' } }
  | { to: '/requests'; search: { tab: 'mine' | 'triage' } }
  | { to: '/shipments' }
  | { to: '/shipments/$shipmentId'; params: { shipmentId: string } }
  | { to: '/plates' }
  | { to: '/datasets' }
  | {
      to: '/datasets/$datasetId/rows'
      params: { datasetId: string }
      search: { row: string; field: string; live: true }
    }
  | { to: '/promotions' }
  | { to: '/materials/$lotId'; params: { lotId: string } }

export function itemLink(item: WorkItem): WorkItemLink {
  const review = (
    meaning?: 'witnessed' | 'reviewed-and-approved',
  ): WorkItemLink | null => {
    if (!item.revisionId) return null
    const revisionId = item.revisionId

    return meaning
      ? {
          to: '/review/$revisionId',
          params: { revisionId },
          search: { signatureMeaning: meaning },
        }
      : { to: '/review/$revisionId', params: { revisionId } }
  }

  const record = (): WorkItemLink =>
    item.recordId
      ? { to: '/records/$recordId', params: { recordId: item.recordId } }
      : { to: '/inbox' }

  switch (item.kind) {
    case 'witness_requested':
      return review('witnessed') ?? { to: '/inbox' }
    case 'review_requested':
      return review() ?? record()
    case 'approval_unsigned':
      return review('reviewed-and-approved') ?? record()
    case 'witness_signed':
      return review() ?? record()

    case 'review_returned':
      return record()
    case 'access_requested':
      return { to: '/settings/workspace/access' }
    case 'access_decided':
      return item.projectId
        ? {
            to: '/projects/$projectId',
            params: { projectId: item.projectId },
          }
        : { to: '/inbox' }
    case 'agent_proposal':
      return item.sourceId
        ? {
            to: '/pipelines/agents',
            search: { view: 'proposals', proposal: item.sourceId },
          }
        : { to: '/pipelines/agents', search: { view: 'proposals' } }
    case 'agent_action_request':
      return { to: '/pipelines/agents', search: { view: 'actions' } }
    case 'watcher_finding':
      return { to: '/settings/account/watchers' }
    case 'qc_violation':
      return item.sourceType === 'instrument' && item.sourceId
        ? {
            to: '/instruments/$instrumentId',
            params: { instrumentId: item.sourceId },
          }
        : { to: '/plates' }
    case 'pipeline_item':
      return { to: '/inbox' }
    case 'plugin_note':
      return item.recordId
        ? { to: '/records/$recordId', params: { recordId: item.recordId } }
        : { to: '/inbox' }
    case 'project_following':
      return item.projectId
        ? {
            to: '/projects/$projectId',
            params: { projectId: item.projectId },
          }
        : { to: '/inbox' }
    case 'verification_requested':
    case 'verification_granted':
      return { to: '/settings/account/signature' }
    case 'invitation_accepted':
      return { to: '/settings/workspace/members' }
    case 'sample_awaiting_release':
    case 'sample_hold_exceeded':
      return item.recordId
        ? { to: '/samples/$sampleId', params: { sampleId: item.recordId } }
        : { to: '/inbox' }
    case 'calibration_overdue':
    case 'qualification_requested':
    case 'qualification_granted':
      return item.sourceId
        ? {
            to: '/instruments/$instrumentId',
            params: { instrumentId: item.sourceId },
          }
        : { to: '/inbox' }
    default:
      break
  }

  if (item.sourceType === 'connector_run' && item.connectorId)
    return {
      to: '/settings/workspace/integrations/$connectorId',
      params: { connectorId: item.connectorId },
    }

  if (item.sourceType === 'dataset_import_file' && item.sourceId)
    return {
      to: '/settings/lab/instruments',
      search: {
        fileId: item.sourceId,
        versionId: item.parserVersionId ?? undefined,
      },
    }

  if (item.kind === 'run_failed' || item.kind === 'run_waiting')
    return { to: '/pipelines', search: { q: item.identifier ?? undefined } }

  if (
    item.kind === 'approval_requested' &&
    item.identifier === 'column_promotion'
  )
    return { to: '/promotions' }

  if (item.kind === 'data_issue')
    return item.datasetId && item.rowId && item.fieldId
      ? {
          to: '/datasets/$datasetId/rows',
          params: { datasetId: item.datasetId },
          search: { row: item.rowId, field: item.fieldId, live: true },
        }
      : { to: '/datasets' }

  if (item.kind === 'reorder_requested' || item.kind === 'reorder_incoming')
    return { to: '/materials', search: { tab: 'orders' } }

  if (item.kind === 'shipment_incoming')
    return item.identifier || item.sourceId
      ? {
          to: '/shipments/$shipmentId',
          params: { shipmentId: item.identifier ?? item.sourceId ?? '' },
        }
      : { to: '/shipments' }

  if (item.kind === 'request_submitted')
    return { to: '/requests', search: { tab: 'triage' } }

  if (item.kind === 'request_update')
    return { to: '/requests', search: { tab: 'mine' } }

  if (item.kind === 'material_expiring')
    return item.recordId
      ? { to: '/materials/$lotId', params: { lotId: item.recordId } }
      : { to: '/materials' }

  return record()
}
