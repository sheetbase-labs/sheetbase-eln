import { useCallback } from 'react'

import { parseWithPluginBarcode } from '#/lib/extensions/plugin-files'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import { resolveScanCode } from './scan-data'
import type { ScanResolution } from './scan-data'

export function useScanCodeResolver(): (
  code: string,
) => Promise<ScanResolution> {
  const readers = useExtensionPoints().data['barcode-formats'].filter(
    (item) => item.declaration.parse,
  )

  return useCallback(
    async (code: string) => {
      const plain = await resolveScanCode(code)

      if (plain.found || readers.length === 0) return plain

      for (const reader of readers) {
        let value: string | null = null

        try {
          value = await parseWithPluginBarcode({
            extensionKey: reader.extensionKey,
            formatId: reader.id,
            text: code.trim(),
          })
        } catch {
          continue
        }

        if (!value || value === code.trim()) continue
        const resolved = await resolveScanCode(value)

        if (resolved.found) return { ...resolved, code: code.trim() }
      }

      return plain
    },
    [readers],
  )
}
