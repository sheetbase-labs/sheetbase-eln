import { createCanvas, loadImage } from '@napi-rs/canvas'

import {
  annotationStrip,
  drawAnnotatedImage,
} from '#/components/notebook/image-annotation-rendering'
import { isInlinePreviewableImage } from '#/lib/file-policy'
import { getObjectStorage } from '#/lib/file-storage'
import { readAnnotations } from '#/lib/image-annotations'
import type { ImageAnnotation } from '#/lib/image-annotations'
import { postgrestSelect } from '#/lib/request-auth'
import { z } from 'zod'

import { registerFont } from './figure-png.server'
import type { ReportPicture } from './report-parts'

/** Wide enough for a page at print quality. */
const LONGEST_SIDE = 2000
const LARGEST_FILE = 25 * 1024 * 1024

const fileBlock = z.object({
  id: z.string(),
  type: z.literal('file'),
  payload: z.looseObject({
    fileRecordId: z.uuid(),
    fileVersion: z.number().int().optional().catch(undefined),
  }),
})

const storedFile = z
  .array(
    z.object({
      storage_key: z.string(),
      status: z.literal('active'),
      media_type: z.string().refine(isInlinePreviewableImage),
      byte_size: z.coerce.number().max(LARGEST_FILE),
    }),
  )
  .nonempty()

async function drawn(
  bytes: ArrayBuffer,
  annotations: readonly ImageAnnotation[],
): Promise<ReportPicture> {
  registerFont()

  const image = await loadImage(Buffer.from(bytes))
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))

  const size = {
    w: Math.max(1, Math.round(image.width * scale)),
    h: Math.max(1, Math.round(image.height * scale)),
  }

  const height = size.h + annotationStrip(annotations, size)
  const canvas = createCanvas(size.w, height)
  const context = canvas.getContext('2d')

  drawAnnotatedImage(
    context,
    (top) => context.drawImage(image, 0, top, size.w, size.h),
    size,
    annotations,
    'Inter',
  )

  return {
    png: new Uint8Array(await canvas.encode('png')),
    width: size.w,
    height,
  }
}

/**
 * The picture files that a report shows, read as the person who downloads it.
 * One they can't open, or that is no picture, is named in the report instead.
 */
export async function loadReportPictures(
  blocks: readonly unknown[],
  token: string,
): Promise<Map<string, ReportPicture>> {
  const found = await Promise.all(
    blocks.map(async (value) => {
      const block = fileBlock.safeParse(value)

      if (!block.success) return []

      const { id, payload } = block.data
      const version = payload.fileVersion

      const row = storedFile.safeParse(
        (
          await postgrestSelect<unknown>(
            'file_objects',
            `record_id=eq.${payload.fileRecordId}${version ? `&version=eq.${version}` : ''}&select=storage_key,status,media_type,byte_size&order=version.desc&limit=1`,
            token,
          )
        ).body,
      )

      if (!row.success) return []

      try {
        const { stream } = await getObjectStorage().getStream(
          row.data[0].storage_key,
        )

        return [
          [
            id,
            await drawn(
              await new Response(stream).arrayBuffer(),
              readAnnotations(payload),
            ),
          ] as const,
        ]
      } catch {
        return []
      }
    }),
  )

  return new Map(found.flat())
}
