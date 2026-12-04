import type { DataClient } from '#/lib/data-client'
import { editSample, transferSample } from '#/lib/samples'
import {
  fetchBoxPositions,
  moveSampleToPosition,
} from '#/lib/storage-positions'
import type { PlaceChoice } from '#/lib/storage-positions'

export interface PlaceSampleInput {
  recordId: string
  expectedMetadataVersion: number
  choice: PlaceChoice

  hasLocation: boolean
  notes?: string
}

export async function placeSample(
  client: DataClient,
  input: PlaceSampleInput,
): Promise<number> {
  const { choice } = input

  if (choice.kind === 'position') {
    const row = await moveSampleToPosition(client, {
      recordId: input.recordId,
      positionId: choice.position.id,
      expectedMetadataVersion: input.expectedMetadataVersion,
      notes: input.notes,
    })

    return row.metadata_version
  }

  const text = choice.text.trim()

  if (input.hasLocation) {
    const row = await transferSample(client, {
      recordId: input.recordId,
      toLocation: text,
      expectedMetadataVersion: input.expectedMetadataVersion,
      notes: input.notes,
    })

    return row.metadataVersion
  }

  const row = await editSample(client, {
    recordId: input.recordId,
    expectedMetadataVersion: input.expectedMetadataVersion,
    properties: { storageLocation: text },
    notes: input.notes,
  })

  return row.metadataVersion
}

export async function placeInSequence(
  client: DataClient,
  tubes: readonly { id: string; metadataVersion: number }[],
  target: { boxId: string; startPositionId?: string | null },
): Promise<number> {
  const cells = (await fetchBoxPositions(client, target.boxId)).sort(
    (a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex,
  )

  const from = target.startPositionId
    ? Math.max(
        0,
        cells.findIndex((cell) => cell.id === target.startPositionId),
      )
    : 0

  const free = cells.slice(from).filter((cell) => cell.status === 'available')
  let placed = 0

  for (const [index, tube] of tubes.entries()) {
    const cell = free.at(index)

    if (!cell) break

    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each tube's move must finish before the next claims a position, and the loop stops at the first refusal.
    await moveSampleToPosition(client, {
      recordId: tube.id,
      positionId: cell.id,
      expectedMetadataVersion: tube.metadataVersion,
    })
    placed += 1
  }

  return placed
}
