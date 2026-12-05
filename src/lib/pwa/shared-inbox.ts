export const SHARE_CACHE = 'sheetbase-share-v1'
export const SHARE_KEY_PREFIX = '/__shared/'

interface LaunchParamsLike {
  files?: ReadonlyArray<{ getFile: () => Promise<File> }>
}

declare global {
  interface Window {
    launchQueue?: {
      setConsumer: (consumer: (params: LaunchParamsLike) => void) => void
    }
  }
}

export async function readSharedFiles(): Promise<File[]> {
  if (typeof caches === 'undefined') return []

  try {
    const cache = await caches.open(SHARE_CACHE)

    const keys = [...(await cache.keys())].sort((a, b) =>
      a.url.localeCompare(b.url, undefined, { numeric: true }),
    )

    const files = await Promise.all(
      keys.map(async (key) => {
        const response = await cache.match(key)

        if (!response) return null

        const name = decodeURIComponent(
          response.headers.get('x-file-name') ?? 'shared-file',
        )

        const type = response.headers.get('content-type') ?? ''

        return new File([await response.blob()], name, { type })
      }),
    )

    return files.filter((file): file is File => file !== null)
  } catch {
    return []
  }
}

export async function clearSharedFiles(): Promise<void> {
  if (typeof caches === 'undefined') return

  try {
    await caches.delete(SHARE_CACHE)
  } catch {
    /* nothing parked */
  }
}

export function onLaunchedWithFiles(
  callback: (files: File[]) => void,
): () => void {
  const queue = window.launchQueue

  if (!queue) return () => undefined
  let live = true
  queue.setConsumer((params) => {
    const handles = params.files ?? []

    if (!live || handles.length === 0) return
    void Promise.all(handles.map((handle) => handle.getFile())).then(
      (files) => {
        if (live) callback(files)
      },
    )
  })

  return () => {
    live = false
  }
}
