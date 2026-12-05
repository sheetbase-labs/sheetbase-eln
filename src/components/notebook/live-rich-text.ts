import * as React from 'react'
import { getSchema } from '@tiptap/react'
import type { Extensions, JSONContent } from '@tiptap/react'
import {
  prosemirrorJSONToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from '@tiptap/y-tiptap'
import type * as Y from 'yjs'

import type { CollabProvider } from '#/lib/collaboration/provider'
import {
  useRoomConnection,
  useRoomProvider,
} from '#/lib/collaboration/room-hooks'
import type { RichTextDocument } from '#/lib/blocks/rich-text-data'
import { useCommittedRef } from './use-committed-ref'

export function liveFieldName(blockId: string): string {
  return `block:${blockId}`
}

function isSeeded(doc: Y.Doc, blockId: string): boolean {
  return (
    doc.getXmlFragment(liveFieldName(blockId)).length > 0 ||
    doc.getMap('seeded').has(blockId)
  )
}

export function seedFragment(
  provider: Pick<CollabProvider, 'doc'>,
  blockId: string,
  extensions: Extensions,
  saved: RichTextDocument,
): void {
  const { doc } = provider
  doc.transact(() => {
    if (isSeeded(doc, blockId)) return
    prosemirrorJSONToYXmlFragment(
      getSchema(extensions),
      saved,
      doc.getXmlFragment(liveFieldName(blockId)),
    )
    doc.getMap('seeded').set(blockId, true)
  })
}

export function fingerprint(json: JSONContent): string {
  const text = JSON.stringify(json)
  let hash = 5381

  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }

  return `${text.length}:${hash}`
}

export function fragmentMatches(
  doc: Y.Doc,
  blockId: string,
  extensions: Extensions,
  saved: RichTextDocument,
): boolean {
  const schema = getSchema(extensions)

  const shared = yXmlFragmentToProseMirrorRootNode(
    doc.getXmlFragment(liveFieldName(blockId)),
    schema,
  ).toJSON()

  return (
    fingerprint(shared) === fingerprint(schema.nodeFromJSON(saved).toJSON())
  )
}

export function reseedFragment(
  provider: Pick<CollabProvider, 'doc'>,
  blockId: string,
  extensions: Extensions,
  saved: RichTextDocument,
): void {
  const { doc } = provider
  doc.transact(() => {
    const fragment = doc.getXmlFragment(liveFieldName(blockId))
    fragment.delete(0, fragment.length)
    prosemirrorJSONToYXmlFragment(getSchema(extensions), saved, fragment)
    doc.getMap('seeded').set(blockId, true)
  })
}

export interface LiveRichText {
  live: boolean
  provider: CollabProvider | null
}

export function useLiveRichText({
  blockId,
  extensions,
  getSaved,
  edited,
}: {
  blockId: string | undefined
  extensions: Extensions
  getSaved: () => RichTextDocument
  edited: () => boolean
}): LiveRichText {
  const provider = useRoomProvider()
  const { synced, canWrite } = useRoomConnection()
  const [liveFor, setLiveFor] = React.useState<CollabProvider | null>(null)

  const [crowded, setCrowded] = React.useState(false)
  React.useEffect(() => {
    if (!provider) {
      setCrowded(false)

      return
    }

    const { awareness } = provider
    const update = () => setCrowded(awareness.getStates().size > 1)
    update()
    awareness.on('change', update)

    return () => awareness.off('change', update)
  }, [provider])
  const latest = useCommittedRef({ extensions, getSaved, edited })

  React.useEffect(() => {
    if (!blockId || !provider || !synced || !canWrite || !crowded) return

    if (liveFor === provider) return

    if (latest.current.edited()) return

    const cancelled = { current: false }
    const wasCancelled = () => cancelled.current
    let timer: ReturnType<typeof setTimeout> | null = null

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms)
      })

    const { doc } = provider

    const finish = () => {
      if (!wasCancelled() && !latest.current.edited()) setLiveFor(provider)
    }

    const onTransaction = () => {
      if (isSeeded(doc, blockId)) {
        stopWatching()
        finish()
      }
    }

    const stopWatching = () => {
      doc.off('afterTransaction', onTransaction)
    }

    const attempt = async (retriesLeft: number) => {
      if (wasCancelled()) return

      if (isSeeded(doc, blockId)) {
        const alone = provider.awareness.getStates().size <= 1
        const saved = latest.current.getSaved()

        if (
          alone &&
          !fragmentMatches(doc, blockId, latest.current.extensions, saved)
        ) {
          reseedFragment(provider, blockId, latest.current.extensions, saved)
        }

        return finish()
      }

      const granted = await provider.claimSeed(blockId)

      if (wasCancelled()) {
        if (granted) provider.releaseSeed(blockId)

        return
      }

      if (granted) {
        seedFragment(
          provider,
          blockId,
          latest.current.extensions,
          latest.current.getSaved(),
        )

        return finish()
      }

      await wait(2500)
      doc.off('afterTransaction', onTransaction)

      if (!wasCancelled() && retriesLeft > 0) await attempt(retriesLeft - 1)
    }

    doc.on('afterTransaction', onTransaction)

    void attempt(2)

    return () => {
      cancelled.current = true

      if (timer) clearTimeout(timer)
      doc.off('afterTransaction', onTransaction)
    }
  }, [blockId, provider, synced, canWrite, crowded, liveFor, latest])

  React.useEffect(() => {
    if (liveFor && liveFor !== provider) setLiveFor(null)
  }, [liveFor, provider])

  return { live: liveFor !== null && liveFor === provider, provider }
}
