import type { DataClient } from '#/lib/data-client'
import { fetchRecord, formatNotebookDateTime } from '#/lib/notebook-data'
import { insertBlock } from '#/lib/notebook-mutations'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import type {
  RichTextPayload,
  RichTextTextNode,
} from '#/lib/blocks/rich-text-data'
import type { PipelineRunWire } from './types'
import { toJson } from '#/lib/json'

export interface CitationSegment {
  text: string
  href?: string
}

export type CitationParagraph = CitationSegment[]

export interface CitedInput {
  name: string
  datasetVersionId: string
  datasetId?: string

  datasetName?: string
  versionLabel?: string
}

export interface CitedOutput {
  label: string
  datasetVersionId: string
  datasetId?: string
  datasetName?: string
}

const link = (text: string, href: string): CitationSegment => ({ text, href })
const plain = (text: string): CitationSegment => ({ text })
const snapshotsPath = (datasetId: string) => `/datasets/${datasetId}/snapshots`
const shortId = (id: string) => id.slice(0, 8)

export function runCitation(
  run: Pick<PipelineRunWire, 'id' | 'status' | 'started_at'>,
  options: {
    pipeline: { id: string; name: string }
    versionNumber: number | null
    inputs: CitedInput[]
    outputs: CitedOutput[]
  },
): CitationParagraph[] {
  const { pipeline } = options

  const version =
    options.versionNumber === null ? '' : ` v${String(options.versionNumber)}`

  const started = formatNotebookDateTime(run.started_at, { zone: true })

  const paragraphs: CitationParagraph[] = [
    [
      plain('Pipeline '),
      link(pipeline.name, `/pipelines/${pipeline.id}/steps`),
      plain(`${version}, run of `),
      link(started, `/pipelines/${pipeline.id}/runs/${run.id}`),
      plain(`: ${run.status}.`),
    ],
  ]

  if (options.inputs.length > 0) {
    const segments: CitationSegment[] = [plain('Inputs: ')]
    options.inputs.forEach((input, index) => {
      if (index > 0) segments.push(plain('; '))
      segments.push(plain(`${input.name} = `))

      const name =
        input.datasetName ?? `dataset ${shortId(input.datasetVersionId)}`

      segments.push(
        input.datasetId
          ? link(name, snapshotsPath(input.datasetId))
          : plain(name),
      )

      if (input.versionLabel) segments.push(plain(` (${input.versionLabel})`))
    })
    segments.push(plain('.'))
    paragraphs.push(segments)
  }

  if (options.outputs.length > 0) {
    const segments: CitationSegment[] = [plain('Kept: ')]
    options.outputs.forEach((output, index) => {
      if (index > 0) segments.push(plain('; '))
      segments.push(plain(`“${output.label}” in `))

      const name =
        output.datasetName ?? `dataset ${shortId(output.datasetVersionId)}`

      segments.push(
        output.datasetId
          ? link(name, snapshotsPath(output.datasetId))
          : plain(name),
      )
    })
    segments.push(plain('.'))
    paragraphs.push(segments)
  }

  return paragraphs
}

export function runCitationPayload(
  paragraphs: CitationParagraph[],
): RichTextPayload {
  return {
    doc: {
      type: 'doc',
      content: paragraphs.map((segments) => ({
        type: 'paragraph' as const,
        content: segments.map(({ text, href }): RichTextTextNode => {
          const node: RichTextTextNode = { type: 'text', text }

          if (href) node.marks = [{ type: 'link', attrs: { href } }]

          return node
        }),
      })),
    },
  }
}

export async function addRunToNotebook(
  client: DataClient,
  args: {
    recordId: string
    paragraphs: CitationParagraph[]
  },
): Promise<{ identifier: string | null }> {
  const record = await fetchRecord(client, args.recordId)
  await insertBlock(client, {
    recordId: args.recordId,
    type: 'rich_text',
    payload: pipelineJsonObjectSchema.parse(
      toJson(runCitationPayload(args.paragraphs)),
    ),
    expectedStructureVersion: record?.structureVersion,
  })

  return { identifier: record?.identifier ?? null }
}
