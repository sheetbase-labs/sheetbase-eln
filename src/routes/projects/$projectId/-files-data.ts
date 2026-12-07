import { formatDate } from '#/lib/format-date'
import type { DataClient } from '#/lib/data-client'
import {
  PROJECT_LIST_PAGE_SIZE,
  projectPageOffset,
} from '#/components/projects/project-lists'
import { getFileType } from '#/components/reui/file-type-data'
import { t } from '#/copy'

interface FileObjectWire {
  id: string
  display_name: string
  media_type: string | null
  byte_size: number | null
  status: string
  version: number
}

interface FileRecordWire {
  id: string
  identifier: string
  title: string
  created_by_user_id: string | null
  created_at: string
  file_objects: FileObjectWire[] | null
}

export type ProjectFileView = 'current' | 'deleted'

export interface ProjectFile {
  /** The file's record, which every link to the file uses. */
  id: string
  identifier: string
  name: string
  mediaType: string | null
  byteSize: number | null
  uploadedBy: string | null
  uploadedAt: string

  /** The file version the next rename, delete or restore applies to. */
  fileId: string | null
  version: number | null
  status: string
}

export interface ProjectFileDisplayRow {
  key: string
  id: string
  name: string
  kind: string
  size: string
  uploadedBy: string
  uploaded: string
  file: ProjectFile
}

export function toFileDisplayRows(
  files: readonly ProjectFile[],
  userLabel: (userId: string) => string,
): ProjectFileDisplayRow[] {
  return files.map((file) => ({
    key: file.id,
    id: file.identifier,
    name: file.name,
    kind: formatKind(file.mediaType),
    size: formatSize(file.byteSize),
    uploadedBy: file.uploadedBy ? userLabel(file.uploadedBy) : '—',
    uploaded: formatDate(file.uploadedAt),
    file,
  }))
}

export interface ProjectFilesPage {
  rows: ProjectFile[]
  total: number
  page: number
}

const OBJECT_STATUSES: Record<ProjectFileView, string> = {
  current: 'in.(active,quarantined,missing)',
  deleted: 'eq.deleted',
}

const FILE_FILTER = (projectId: string, view: ProjectFileView) =>
  `project_id=eq.${encodeURIComponent(projectId)}&kind=eq.file&deleted_at=is.null` +
  `&file_objects.status=${OBJECT_STATUSES[view]}`

const OBJECT_COLUMNS = 'id,display_name,media_type,byte_size,status,version'

export async function fetchProjectFilesPage(
  client: DataClient,
  projectId: string,
  page: number,
  view: ProjectFileView = 'current',
): Promise<ProjectFilesPage> {
  const filter = FILE_FILTER(projectId, view)
  const offset = projectPageOffset(page)

  const [records, total] = await Promise.all([
    client.list<FileRecordWire>(
      'records',
      `?${filter}&order=created_at.desc,id.asc&limit=${PROJECT_LIST_PAGE_SIZE}&offset=${offset}` +
        `&select=id,identifier,title,created_by_user_id,created_at,file_objects!inner(${OBJECT_COLUMNS})`,
    ),
    client.count('records', `?${filter}&select=id,file_objects!inner(id)`),
  ])

  const rows = records.map((record) => {
    // A file with several versions is shown as its newest one.
    const object = [...(record.file_objects ?? [])]
      .sort((a, b) => b.version - a.version)
      .at(0)

    return {
      id: record.id,
      identifier: record.identifier,
      name: object?.display_name ?? record.title,
      mediaType: object?.media_type ?? null,
      byteSize: object?.byte_size ?? null,
      uploadedBy: record.created_by_user_id,
      uploadedAt: record.created_at,
      fileId: object?.id ?? null,
      version: object?.version ?? null,
      status: object?.status ?? 'active',
    }
  })

  return { rows, total, page }
}

export function renameProjectFile(
  client: Pick<DataClient, 'rpc'>,
  file: Pick<ProjectFile, 'fileId' | 'version'>,
  name: string,
) {
  return client.rpc('rename_file', {
    p_file_id: file.fileId,
    p_expected_version: file.version,
    p_display_name: name,
  })
}

export function deleteProjectFile(
  client: Pick<DataClient, 'rpc'>,
  file: Pick<ProjectFile, 'fileId' | 'version'>,
) {
  return client.rpc('delete_file', {
    p_file_id: file.fileId,
    p_expected_version: file.version,
  })
}

export function restoreProjectFile(
  client: Pick<DataClient, 'rpc'>,
  file: Pick<ProjectFile, 'fileId' | 'version'>,
) {
  return client.rpc('restore_file', {
    p_file_id: file.fileId,
    p_expected_version: file.version,
  })
}

function formatSize(bytes: number | null): string {
  if (bytes == null) return '—'

  if (bytes < 1024) return `${bytes} B`

  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatKind(mediaType: string | null): string {
  if (!mediaType) return '—'

  const key = getFileType(mediaType)

  if (key !== 'empty' && key.length <= 6) return key.toUpperCase()

  const family = mediaType.split('/')[0]

  return family && family !== 'application'
    ? family.charAt(0).toUpperCase() + family.slice(1)
    : t('projects.projectFiles.otherKind')
}
