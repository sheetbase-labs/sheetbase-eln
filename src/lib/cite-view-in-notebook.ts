import { freezeChart } from './chart-data'
import {
  composeAnalysisDefinition,
  freezeAnalysisBlock,
} from './analysis-definitions-data'
import { recordAnalysisCitation } from './analysis-studio-data'
import type { AnalysisViewWire } from './analysis-studio-data'
import type { DataClient } from './data-client'
import { plainTextToRichText } from './blocks/plain-text'
import { fetchRecord } from './notebook-data'
import { insertBlock, insertSheetInstanceBlock } from './notebook-mutations'
import { pipelineJsonObjectSchema } from './pipelines/types'
import { writeGridToSheet } from './sheet-grid-write'

export async function citeViewInNotebook(
  client: DataClient,
  args: {
    view: AnalysisViewWire
    recordId: string
    caption: string
    afterBlockId?: string
  },
): Promise<{ blockId: string; identifier: string | null }> {
  const { view, recordId } = args
  const caption = args.caption.trim()
  const target = await fetchRecord(client, recordId)

  const place = {
    recordId,
    expectedStructureVersion: target?.structureVersion,
    afterBlockId: args.afterBlockId,
  }

  let blockId: string

  if (view.charts[0].datasets.length === 1) {
    const definition = await composeAnalysisDefinition(client, {
      chartViewId: view.id,
      name: caption,
    })

    const inserted = await insertBlock(client, {
      ...place,
      type: 'analysis',
      payload: { title: caption, definitionId: definition.id },
    })

    await freezeAnalysisBlock(client, {
      blockId: inserted.block.id,
      expectedVersion: inserted.block.version,
    })
    blockId = inserted.block.id
  } else {
    const inserted = await insertBlock(client, {
      ...place,
      type: 'chart',
      payload: pipelineJsonObjectSchema.parse({
        title: caption,
        spec: view.charts[0],
      }),
    })

    await freezeChart(client, {
      blockId: inserted.block.id,
      expectedVersion: inserted.block.version,
    })
    blockId = inserted.block.id
  }

  await recordAnalysisCitation(client, recordId, view)

  return { blockId, identifier: target?.identifier ?? null }
}

export async function addSummaryTableToNotebook(
  client: DataClient,
  args: {
    recordId: string
    heading: string
    columns: string[]
    rows: string[][]
    afterBlockId?: string
  },
): Promise<{ blockId: string }> {
  const target = await fetchRecord(client, args.recordId)

  const heading = await insertBlock(client, {
    recordId: args.recordId,
    type: 'rich_text',
    afterBlockId: args.afterBlockId,
    expectedStructureVersion: target?.structureVersion,
    payload: pipelineJsonObjectSchema.parse(
      plainTextToRichText(`## ${args.heading}`),
    ),
  })

  const sheet = await insertSheetInstanceBlock(client, {
    recordId: args.recordId,
    afterBlockId: heading.block.id,
  })

  await writeGridToSheet(client, sheet.instanceId, {
    columns: args.columns,
    rows: args.rows,
  })

  return { blockId: sheet.block.id }
}
