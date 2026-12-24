import { uploadImportFile } from '#/lib/import/data'
import { uploadProjectFile } from '#/lib/upload-project-file'

import type { MoveAttachment } from './attachments'
import type { MoveFileItem } from './client'
import type { PlannedFile } from './check'

/**
 * Send each notebook and data file where the runner finds it: a notebook as
 * a file in the project, a data file through the import upload. One at a
 * time, so a slow connection isn't asked for everything at once.
 */
export async function uploadMoveFiles(
  planned: readonly PlannedFile[],
  attachments: readonly MoveAttachment[],
  projectId: string,
  failed: { authorize: string; upload: string },
): Promise<MoveFileItem[]> {
  return planned.reduce<Promise<MoveFileItem[]>>(
    (previous, item) =>
      previous.then(async (done) => {
        const attachment = attachments.find((a) => a.id === item.fileId)

        if (!attachment) return done

        const base = {
          kind: item.kind,
          key: item.key,
          name: item.name,
          sha256: item.sha256,
          project: item.project,
        }

        if (item.kind === 'notebooks') {
          const fileRecordId = await uploadProjectFile(
            projectId,
            attachment.file,
            failed,
          )

          return [...done, { ...base, fileRecordId }]
        }

        const uploaded = await uploadImportFile({ file: attachment.file })

        return [...done, { ...base, importFileId: uploaded.fileId }]
      }),
    Promise.resolve([]),
  )
}
