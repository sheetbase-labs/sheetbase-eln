import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import { Button } from '#/components/ui/button'
import { t } from '#/copy'
import { Card } from '#/components/ui/card'

export default function PdfView({
  bytes,
  name,
  tall,
}: {
  bytes: Uint8Array
  name: string
  tall?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [failed, setFailed] = useState(false)
  const [previousBytes, setPreviousBytes] = useState(bytes)

  if (previousBytes !== bytes) {
    setPreviousBytes(bytes)
    setDoc(null)
    setPage(1)
    setFailed(false)
  }

  useEffect(() => {
    const lifetime = { cancelled: false, destroy: () => {} }

    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')

        const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
          .default

        pdfjs.GlobalWorkerOptions.workerSrc = worker
        const task = pdfjs.getDocument({ data: bytes.slice() })
        lifetime.destroy = () => {
          void task.destroy()
        }

        if (lifetime.cancelled) lifetime.destroy()
        const opened = await task.promise

        if (!lifetime.cancelled) setDoc(opened)
      } catch {
        if (!lifetime.cancelled) setFailed(true)
      }
    })()

    return () => {
      lifetime.cancelled = true
      lifetime.destroy()
    }
  }, [bytes])

  useEffect(() => {
    if (!doc || !canvas.current || !frame.current) return
    const run = { cancelled: false, cancel: () => {} }
    const target = canvas.current
    const width = frame.current.clientWidth || 640
    void (async () => {
      try {
        const p = await doc.getPage(page)
        const natural = p.getViewport({ scale: 1 })
        const scale = Math.min(Math.max(width / natural.width, 0.5), 2.5)
        const viewport = p.getViewport({ scale })
        const ratio = window.devicePixelRatio || 1
        const context = target.getContext('2d')

        if (!context || run.cancelled) return
        target.width = Math.floor(viewport.width * ratio)
        target.height = Math.floor(viewport.height * ratio)
        target.style.width = `${Math.floor(viewport.width)}px`
        target.style.height = `${Math.floor(viewport.height)}px`
        context.setTransform(ratio, 0, 0, ratio, 0, 0)

        const task = p.render({
          canvasContext: context,
          canvas: target,
          viewport,
        })

        run.cancel = () => task.cancel()
        await task.promise
      } catch {
        if (!run.cancelled) setFailed(true)
      }
    })()

    return () => {
      run.cancelled = true
      run.cancel()
    }
  }, [doc, page])

  if (failed) {
    return (
      <p role="alert" className="text-prose text-fg-muted">
        {t('notebook.officeFiles.couldNotOpen')}
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="num text-caption text-fg-muted">
          {doc
            ? t('notebook.officeFiles.pageOf', {
                number: page,
                count: doc.numPages,
              })
            : t('notebook.officeFiles.loading')}
        </p>
        <div className="flex gap-1">
          <Button
            size="sm"
            icon="chevronLeft"
            aria-label={t('notebook.officeFiles.previousSlide')}
            disabled={!doc || page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          />
          <Button
            size="sm"
            icon="chevronRight"
            aria-label={t('notebook.officeFiles.nextSlide')}
            disabled={!doc || page >= doc.numPages}
            onClick={() =>
              setPage((p) => (doc ? Math.min(doc.numPages, p + 1) : p))
            }
          />
        </div>
      </div>
      <Card
        render={<div ref={frame} />}
        padding="sm"

        className={
          tall
            ? 'max-h-[70vh] overflow-auto bg-surface-muted/40'
            : 'max-h-96 overflow-auto bg-surface-muted/40'
        }
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label={name}
          className="mx-auto block bg-white"
        />
      </Card>
    </div>
  )
}
