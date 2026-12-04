import type { DataClient } from '#/lib/data-client'
import {
  createSheetInstanceFromDefinition,
  resolveSheetInstanceRowIdentity,
  sheetInstanceFromWire,
} from '#/lib/sheet-instance-data'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import type { SheetInstanceState } from '#/lib/sheet-instance'

export interface DatasetSheetOption {
  versionId: string
  definitionId: string
  definitionName: string
  version: number

  datasetParameterId: string | null
  unavailableReason?: string | null
}

export async function fetchDatasetSheetOptions(
  client: DataClient,
  datasetId: string,
): Promise<DatasetSheetOption[]> {
  const options = await client.rpc<DatasetSheetOption[]>(
    'dataset_sheet_options',
    {
      p_dataset_id: datasetId,
    },
  )

  return options.sort((a, b) =>
    a.definitionName.localeCompare(b.definitionName),
  )
}

export function startingSheetState(): Omit<SheetInstanceState, 'presentation'> {
  return {
    bindings: [],
    localFields: [],
    localValues: {},
    calculationOverrides: {},
    provenance: { createdFrom: 'definition_version' },
  }
}

export async function openDatasetInSheet(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    option: Pick<DatasetSheetOption, 'versionId' | 'datasetParameterId'>
    datasetId: string
    projectId: string | null
    notebookRecordId?: string | null
  },
): Promise<SheetInstance> {
  if (!input.option.datasetParameterId) {
    throw new Error(
      'This definition cannot open the selected dataset with its required inputs.',
    )
  }

  const instance = await createSheetInstanceFromDefinition(
    {
      workspaceId: input.workspaceId,
      name: input.name.trim() || 'Untitled sheet',
      projectId: input.projectId,
      notebookRecordId: input.notebookRecordId ?? null,
      sourceDefinitionVersionId: input.option.versionId,
      state: startingSheetState(),
      parameterInputs: [
        {
          parameterId: input.option.datasetParameterId,
          kind: 'dataset',
          datasetId: input.datasetId,
        },
      ],
    },
    client,
  )

  return resolveSheetInstanceRowIdentity(instance.id, instance.revision, client)
}

export interface OpenedDatasetSheet {
  instance: SheetInstance

  blockId: string | null
}

export async function openDatasetInNewSheet(
  client: DataClient,
  input: {
    datasetId: string
    name?: string | null
    projectId?: string | null
    notebookRecordId?: string | null
    afterBlockId?: string | null
  },
): Promise<OpenedDatasetSheet> {
  const result = await client.rpc<{
    instance: unknown
    block?: { id?: string } | null
  }>('open_dataset_in_sheet', {
    p_dataset_id: input.datasetId,
    p_name: input.name?.trim() || null,
    p_notebook_record_id: input.notebookRecordId ?? null,
    p_project_id: input.projectId ?? null,
    p_after_block_id: input.afterBlockId ?? null,
  })

  return {
    instance: sheetInstanceFromWire(result.instance),
    blockId: result.block?.id ?? null,
  }
}
