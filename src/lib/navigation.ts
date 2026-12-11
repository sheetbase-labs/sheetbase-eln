import { z } from 'zod'

import { isModelKind } from '#/lib/record-kind-names'

export function projectPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`
}

export function experimentPath(experimentId: string): string {
  return `/experiments/${encodeURIComponent(experimentId)}`
}

export function recordPath(recordId: string): string {
  return `/records/${encodeURIComponent(recordId)}`
}

export function datasetPath(datasetId: string): string {
  return `/datasets/${encodeURIComponent(datasetId)}`
}

export function datasetValuePath(
  datasetId: string,
  rowId: string,
  fieldId: string,
): string {
  return `${datasetPath(datasetId)}/rows?row=${encodeURIComponent(rowId)}&field=${encodeURIComponent(fieldId)}&live=true`
}

export function datasetVersionPath(
  datasetId: string,
  versionId: string,
): string {
  return `${datasetPath(datasetId)}/rows?snapshot=${encodeURIComponent(versionId)}`
}

export function sheetPath(sheetId: string): string {
  return `/sheets/${encodeURIComponent(sheetId)}`
}

export function samplePath(sampleId: string): string {
  return `/samples/${encodeURIComponent(sampleId)}`
}

export function reagentPath(reagentId: string): string {
  return `/materials/${encodeURIComponent(reagentId)}`
}

export function notebookTemplatePath(templateId: string): string {
  return `/templates/${encodeURIComponent(templateId)}`
}

export function reportPath(reportRecordId: string): string {
  return `/reports/${encodeURIComponent(reportRecordId)}`
}

export function protocolTemplatePath(templateRecordId: string): string {
  return `/protocols/${encodeURIComponent(templateRecordId)}`
}

export function recordDestination(kind: string, recordId: string): string {
  switch (kind) {
    case 'dataset':
      return datasetPath(recordId)
    case 'sample':
      return samplePath(recordId)
    case 'material':
      return reagentPath(recordId)
    case 'protocol_template':
      return protocolTemplatePath(recordId)
    case 'experiment':
      return experimentPath(recordId)
    case 'report':
      return reportPath(recordId)
    default:
      return isModelKind(kind)
        ? `/models/${encodeURIComponent(kind)}/records/${encodeURIComponent(recordId)}`
        : recordPath(recordId)
  }
}

export type ObjectKind =
  | 'project'
  | 'experiment'
  | 'record'
  | 'sample'
  | 'material'
  | 'dataset'
  | 'instrument'
  | 'sheet'
  | 'pipeline'
  | 'pipeline_run'
  | 'analysis'
  | 'protocol_template'
  | 'report'
  | 'review'
  | 'plate_run'
  | 'shipment'

const OBJECT_KIND_ALIASES = new Map<string, ObjectKind>([
  ['protocol', 'protocol_template'],
  ['reagent', 'material'],
  ['analysis_view', 'analysis'],
  ['dataset_import', 'dataset'],
])

export function isLinkableObjectKind(kind: string): kind is ObjectKind {
  return objectPath(kind, 'x') !== null
}

export function objectPath(kind: string, ref: string): string | null {
  const key = encodeURIComponent(ref)

  switch (OBJECT_KIND_ALIASES.get(kind) ?? kind) {
    case 'project':
      return `/projects/${key}`
    case 'experiment':
      return experimentPath(ref)
    case 'record':
      return recordPath(ref)
    case 'sample':
      return samplePath(ref)
    case 'material':
      return reagentPath(ref)
    case 'dataset':
      return `/datasets/${key}`
    case 'instrument':
      return `/instruments/${key}`
    case 'sheet':
      return sheetPath(ref)
    case 'pipeline':
      return `/pipelines/${key}/steps`
    case 'pipeline_run':
      return `/pipelines/runs/${key}`
    case 'analysis':
      return `/analysis/${key}`
    case 'protocol_template':
      return protocolTemplatePath(ref)
    case 'report':
      return reportPath(ref)
    case 'review':
      return `/review/${key}`
    case 'plate_run':
      return `/plates?run=${key}`
    case 'shipment':
      return `/shipments/${key}`
    default:
      return null
  }
}

export type CanonicalSearchResultType =
  | 'record'
  | 'file'
  | 'dataset'
  | 'sheet'
  | 'template'
  | 'comment'
  | 'project'
  | 'pipeline'
  | 'analysis'
  | 'dataset_row'
  | 'sheet_row'
  | 'instrument'
  | 'instrument_run'
  | 'booking'
  | 'storage_location'
  | 'client'
  | 'deviation'
  | 'plate_design'
  | 'parser'
  | 'person'
  | 'shipment'

export function searchResultDestination(
  resultType: CanonicalSearchResultType,
  recordId: string,
  ownerScopedLink?: string,
): string {
  switch (resultType) {
    case 'comment': {
      const base = 'https://sheetbase.invalid'
      const url = new URL(ownerScopedLink ?? '', base)
      const path = url.pathname.split('/')
      const frozen = path[1] === 'review'

      if (
        !ownerScopedLink?.startsWith('/') ||
        url.origin !== base ||
        url.hash ||
        path.length !== 3 ||
        (!frozen && path[1] !== 'sheets') ||
        !z.uuid().safeParse(path[2]).success ||
        !z.uuid().safeParse(recordId).success ||
        url.searchParams.get('commentId') !== recordId ||
        url.searchParams.size !== (frozen ? 2 : 1) ||
        (frozen && url.searchParams.get('tab') !== 'comments')
      )
        throw new Error(
          'Comment search requires a valid owner-scoped destination.',
        )

      return ownerScopedLink
    }

    case 'dataset':
      return datasetPath(recordId)
    case 'sheet':
      return sheetPath(recordId)
    case 'template':
      return notebookTemplatePath(recordId)
    case 'project':
    case 'pipeline':
    case 'analysis':
      return objectPath(resultType, recordId) ?? recordPath(recordId)
    case 'record':
    case 'file':
      return recordPath(recordId)
    default:
      return ownerScopedLink?.startsWith('/') &&
        !ownerScopedLink.startsWith('//')
        ? ownerScopedLink
        : recordPath(recordId)
  }
}

export interface NavigationBreadcrumb {
  label: string
  to?: string
}

export function objectContextBreadcrumbs(options: {
  objectLabel: string
  project?: { id: string; title: string } | null
  owningRecord?: { id: string; title: string } | null
}): NavigationBreadcrumb[] {
  const crumbs: NavigationBreadcrumb[] = []

  if (options.project || options.owningRecord) {
    crumbs.push({ label: 'Projects', to: '/projects' })
  }

  if (options.project) {
    crumbs.push({
      label: options.project.title,
      to: projectPath(options.project.id),
    })
  }

  if (options.owningRecord) {
    crumbs.push({
      label: options.owningRecord.title,
      to: recordPath(options.owningRecord.id),
    })
  }

  crumbs.push({ label: options.objectLabel })

  return crumbs
}
