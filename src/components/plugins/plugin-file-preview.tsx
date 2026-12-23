import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'

import { CodeEditor } from '#/components/code-editor/code-editor'
import { Banner } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { PreviewGrid } from '#/components/inventory/preview-grid'
import { t } from '#/copy'
import { fileExtension, previewWithPlugin } from '#/lib/extensions/plugin-files'
import type { PluginFilePreview } from '#/lib/extensions/plugin-files'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'

type PluginPreviewRow = Extract<
  PluginFilePreview,
  { kind: 'table' }
>['rows'][number]

const previewCellText = z.preprocess(
  (value) => (value === null || value === undefined ? '—' : value),
  z.coerce.string(),
)

function previewCellTextOf(row: PluginPreviewRow, column: string): string {
  return previewCellText.parse(row[column])
}

export function usePluginPreview(fileName: string) {
  const points = useExtensionPoints()
  const extension = fileExtension(fileName)

  if (!extension) return undefined

  return points.data.previews.find((item) =>
    item.declaration.extensions.includes(extension),
  )
}

export function PluginFilePreview({
  fileRecordId,
  fileName,
}: {
  fileRecordId: string
  fileName: string
}) {
  const preview = usePluginPreview(fileName)
  const [open, setOpen] = useState(false)

  const show = useMutation({
    mutationFn: async () => {
      if (!preview) throw new Error('No plugin reads this file.')
      const response = await fetch(`/api/files/${fileRecordId}/download`)

      if (!response.ok) throw new Error('The file could not be loaded.')
      const file = new File([await response.blob()], fileName)

      return previewWithPlugin({
        extensionKey: preview.extensionKey,
        previewId: preview.id,
        encoding: preview.declaration.encoding,
        file,
      })
    },
  })

  const data = show.data

  if (!preview) return null

  return (
    <div
      className="space-y-2"
      data-keep-preview
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Button
        size="sm"
        aria-expanded={open}
        onClick={() => {
          const next = !open
          setOpen(next)

          if (next && !show.data) show.mutate()
        }}
      >
        {open
          ? t('plugins.preview.hide', { name: preview.declaration.title })
          : t('plugins.preview.open', { name: preview.declaration.title })}
      </Button>
      {open && show.isPending ? (
        <p className="text-caption text-fg-muted">
          {t('plugins.preview.reading')}
        </p>
      ) : null}
      {open && show.error ? (
        <Banner tone="bad">
          {t('plugins.preview.failed', { reason: show.error.message })}
        </Banner>
      ) : null}
      {open && data?.kind === 'text' ? (
        <CodeEditor
          readOnly
          wrap
          lineNumbers={false}
          ariaLabel={t('plugins.preview.textAria', { name: fileName })}
          value={data.text}
          minHeight="72px"
          maxHeight="320px"
        />
      ) : null}
      {open && data?.kind === 'table' ? (
        <div className="overflow-hidden rounded-md border">
          <PreviewGrid
            label={fileName}
            columns={data.columns}
            rows={data.rows.map((row) =>
              Object.fromEntries(
                data.columns.map((column) => [
                  column,
                  previewCellTextOf(row, column),
                ]),
              ),
            )}
            maxHeight={320}
          />
        </div>
      ) : null}
      <p className="text-caption text-fg-muted">
        {t('plugins.preview.from', { plugin: preview.extensionName })}
      </p>
    </div>
  )
}
