import { z } from 'zod'

import { postgrestSelect } from '#/lib/request-auth'
import { figurePng } from './figure-png.server'
import { buildRecordFigures } from './record-figures'
import {
  missingSheets,
  reportDocument,
  reportInputs,
  sheetKey,
} from './report-document'
import type {
  ReportDocument,
  ReportFormat,
  ReportInputs,
} from './report-document'
import { renderReportDocx } from './report-docx'
import { renderReportHtml } from './report-html'
import { renderReportPdf } from './report-pdf'

const sheetRows = z.array(
  z.object({
    revision_id: z.string(),
    block_id: z.string(),
    instance_id: z.string(),
    instance_revision: z.union([z.number(), z.string()]),
    source_definition_version_id: z.string().nullable(),
    instance_state: z.unknown(),
    dataset_versions: z.unknown(),
    composed_grid: z.unknown(),
  }),
)

/** Reports made before sections kept their tables still name the version. */
async function loadMissingSheets(
  inputs: ReportInputs,
  token: string,
): Promise<Map<string, unknown>> {
  const revisions = [
    ...new Set(missingSheets(inputs).map((sheet) => sheet.revisionId)),
  ].filter((id) => z.uuid().safeParse(id).success)

  if (revisions.length === 0) return new Map()

  const found = await postgrestSelect<unknown>(
    'revision_sheet_evidence',
    `revision_id=in.(${revisions.join(',')})&select=revision_id,block_id,instance_id,instance_revision,source_definition_version_id,instance_state,dataset_versions,composed_grid`,
    token,
  )

  return new Map(
    sheetRows
      .catch([])
      .parse(found.body)
      .map((row) => [
        sheetKey(row.revision_id, row.block_id),
        {
          blockId: row.block_id,
          instanceId: row.instance_id,
          instanceRevision: row.instance_revision,
          sourceDefinitionVersionId: row.source_definition_version_id,
          instanceState: row.instance_state,
          datasetBindings: row.dataset_versions,
          composedGrid: row.composed_grid,
        },
      ]),
  )
}

/** A generated report, ready to write out in any format. */
export async function loadReportDocument(
  generation: {
    generation_inputs: unknown
    output_checksum: string
    generated_at: string
  },
  token: string,
): Promise<ReportDocument> {
  const inputs = reportInputs(generation.generation_inputs)

  const [sheets, figures] = await Promise.all([
    loadMissingSheets(inputs, token),
    buildRecordFigures(
      inputs.sections.flatMap((section) =>
        section.frozenPayload.block ? [section.frozenPayload.block] : [],
      ),
      token,
    ),
  ])

  return reportDocument(
    inputs,
    {
      checksum: generation.output_checksum,
      generatedAt: generation.generated_at,
    },
    { sheets, figures },
  )
}

export function renderReport(
  document: ReportDocument,
  format: ReportFormat,
): Promise<Uint8Array> {
  switch (format) {
    case 'docx':
      return renderReportDocx(document, figurePng)
    case 'pdf':
      return renderReportPdf(document)
    case 'html':
      return renderReportHtml(document)
  }
}
