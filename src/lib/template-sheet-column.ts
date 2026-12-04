import type { DataClient } from './data-client'
import {
  retargetNotebookTemplateSheetPlacement,
  notebookTemplateDataClient,
} from './notebook-template-data'
import {
  createSheetDefinitionVersion,
  publishSheetDefinitionVersion,
} from './sheet-definition-data'
import type { SheetDefinitionConfiguration } from './sheet-definition'

export interface TemplateSheetColumnTarget {
  definitionId: string

  definitionRevision: number
  templateVersionId: string

  templateRevision: number
  placementId: string
}

export async function addColumnToTemplateSheet(
  target: TemplateSheetColumnTarget,

  configuration: SheetDefinitionConfiguration,
  client: DataClient = notebookTemplateDataClient,
): Promise<void> {
  const draft = await createSheetDefinitionVersion(
    target.definitionId,
    target.definitionRevision,
    configuration,
    client,
  )

  const published = await publishSheetDefinitionVersion(
    draft.id,
    draft.revision,
    client,
  )

  await retargetNotebookTemplateSheetPlacement(
    {
      versionId: target.templateVersionId,
      expectedRevision: target.templateRevision,
      placementId: target.placementId,
      targetDefinitionVersionId: published.id,
    },
    client,
  )
}
