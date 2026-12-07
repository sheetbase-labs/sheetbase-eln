import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { parsePlateTable } from '#/lib/plate-assay'
import type { AssayWell } from '#/lib/plate-assay'
import { LAYOUT_HEADER } from '#/lib/plate-map-fill'
import {
  FORMAT_DIMENSIONS,
  PLATE_MAP_SPEC_VERSION,
  parseWellCode,
} from '#/lib/plate-map'
import type { PlateFormat } from '#/lib/plate-map'
import { savePlateLayoutTemplate } from '#/lib/plate-designer'
import type { PlateLayoutTemplateWire } from '#/lib/plate-designer'

export const layoutTemplateKeys = {
  all: ['plate-layout-templates'] as const,
}

export async function fetchLayoutTemplates(
  client: DataClient,
): Promise<PlateLayoutTemplateWire[]> {
  return client.list<PlateLayoutTemplateWire>(
    'plate_layout_templates',
    '?status=eq.active&order=name&limit=500',
  )
}

/** A layout list as the New plate run dialog reads it: well, role, sample, concentration, unit, dilution. */
export function layoutTextOfWells(wells: readonly AssayWell[]): string {
  const lines = wells.map((well) =>
    [
      well.wellCode,
      well.role,
      well.sampleLabel ?? '',
      well.concentration != null ? String(well.concentration) : '',
      well.concentrationUnit ?? '',
      well.dilution ? String(well.dilution) : '',
    ].join(','),
  )

  return [LAYOUT_HEADER, ...lines].join('\n')
}

const storedLayout = z.object({
  text: z.string().optional().catch(undefined),
  wells: z
    .array(
      z.object({
        wellCode: z.string(),
        role: z.string(),
        sampleRef: z
          .object({ identifier: z.string().optional().catch(undefined) })
          .nullish()
          .catch(undefined),
      }),
    )
    .optional()
    .catch(undefined),
})

/** The text a saved layout fills in. Layouts saved here keep their text; ones the assistant saved from a design are rebuilt from their wells. */
export function layoutTextOfTemplate(
  template: Pick<PlateLayoutTemplateWire, 'layout'>,
): string {
  const layout = storedLayout.parse(template.layout)

  if (layout.text && layout.text.trim() !== '') return layout.text

  const lines = (layout.wells ?? []).map((well) =>
    [
      well.wellCode,
      well.role,
      well.sampleRef?.identifier ?? '',
      '',
      '',
      '',
    ].join(','),
  )

  return lines.length > 0 ? [LAYOUT_HEADER, ...lines].join('\n') : ''
}

export function layoutWellCount(text: string): number {
  return text.trim() === '' ? 0 : parsePlateTable(text).wells.length
}

export async function saveLayoutFromText(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    description?: string
    format: PlateFormat
    text: string
  },
): Promise<PlateLayoutTemplateWire> {
  const { rows, cols } = FORMAT_DIMENSIONS[input.format]
  const parsed = parsePlateTable(input.text)

  const wells = parsed.wells.flatMap((well) => {
    const at = parseWellCode(well.wellCode)

    return at
      ? [
          {
            wellCode: well.wellCode,
            row: at.row,
            col: at.col,
            role: well.role,
          },
        ]
      : []
  })

  return savePlateLayoutTemplate(client, {
    workspaceId: input.workspaceId,
    name: input.name.trim(),
    description: input.description,
    format: input.format,
    rows,
    cols,
    layout: {
      specVersion: PLATE_MAP_SPEC_VERSION,
      format: input.format,
      rows,
      cols,
      wells,
      text: input.text,
    },
  })
}
