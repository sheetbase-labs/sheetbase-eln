import { createDataClient } from '#/lib/data-client'

const client = createDataClient()

/** What `move_to_folder` can file besides records. */
export type FolderItemKind =
  'sheet_instance' | 'dataset' | 'analysis_view' | 'pipeline_definition'

export interface FolderChoice {
  id: string
  projectId: string
  parentId: string | null
  name: string
}

interface FolderWire {
  id: string
  project_id: string
  parent_id: string | null
  name: string
}

export const folderItemKeys = {
  all: ['folder-items'] as const,
  placement: (kind: FolderItemKind, id: string) =>
    ['folder-items', 'placement', kind, id] as const,
  folders: (projectId: string | null) =>
    ['folder-items', 'folders', projectId ?? 'workspace'] as const,
  inFolders: (folderIds: readonly string[]) =>
    ['folder-items', 'in', ...folderIds] as const,
}

/**
 * The folders an object may be filed in. A dataset or sheet can only sit in
 * folders of its own project, so those pass `projectId`; a pipeline or analysis
 * has no project and may sit in any folder of the workspace.
 */
export async function fetchFolderChoices(
  projectId: string | null,
): Promise<FolderChoice[]> {
  const scope = projectId
    ? `&project_id=eq.${encodeURIComponent(projectId)}`
    : ''

  const rows = await client.list<FolderWire>(
    'folders',
    `?archived_at=is.null${scope}&order=name.asc&select=id,project_id,parent_id,name`,
  )

  return rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    name: row.name,
  }))
}

/** The folder an object sits in now, or null when it is unfiled. */
export async function fetchFolderPlacement(
  kind: FolderItemKind,
  id: string,
): Promise<string | null> {
  const rows = await client.list<{ folder_id: string }>(
    'folder_items',
    `?object_kind=eq.${kind}&object_id=eq.${encodeURIComponent(id)}&select=folder_id&limit=1`,
  )

  return rows[0]?.folder_id ?? null
}

export interface FolderItemRow {
  kind: FolderItemKind
  id: string
  folderId: string
}

/** Everything filed (other than records) in the given folders. */
export async function fetchItemsInFolders(
  folderIds: readonly string[],
): Promise<FolderItemRow[]> {
  if (folderIds.length === 0) return []

  const rows = await client.list<{
    object_kind: FolderItemKind
    object_id: string
    folder_id: string
  }>(
    'folder_items',
    `?folder_id=in.(${folderIds.map(encodeURIComponent).join(',')})&select=object_kind,object_id,folder_id`,
  )

  return rows.map((row) => ({
    kind: row.object_kind,
    id: row.object_id,
    folderId: row.folder_id,
  }))
}

export async function moveItemToFolder(
  kind: FolderItemKind,
  id: string,
  folderId: string | null,
): Promise<number> {
  return client.rpc<number>('move_to_folder', {
    p_items: [{ kind, id }],
    p_folder_id: folderId,
  })
}

export function folderPath(
  folder: FolderChoice,
  byId: ReadonlyMap<string, FolderChoice>,
): string {
  const parts = [folder.name]
  let parent = folder.parentId ? byId.get(folder.parentId) : undefined
  let guard = 0

  while (parent && guard < 20) {
    parts.unshift(parent.name)
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
    guard += 1
  }

  return parts.join(' / ')
}
