import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchLayoutTemplates,
  layoutTemplateKeys,
  layoutTextOfTemplate,
  layoutWellCount,
  saveLayoutFromText,
} from '#/lib/plate-layout-templates'
import type { PlateFormat } from '#/lib/plate-map'

const client = notebookDataClient

/** Start the layout from one the lab saved, or save the one typed here for next time. */
export function PlateLayoutTemplates({
  layout,
  format,
  onLayout,
}: {
  layout: string
  format: PlateFormat | null
  onLayout: (text: string) => void
}) {
  const { auth } = useRouteContext({ from: '__root__' })
  const queryClient = useQueryClient()
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  const templates = useQuery({
    queryKey: layoutTemplateKeys.all,
    queryFn: () => fetchLayoutTemplates(client),
    staleTime: 15_000,
  })

  const saved = useMutation({
    mutationFn: () => {
      if (!format) throw new Error(t('plates.layouts.needsWells'))

      return saveLayoutFromText(client, {
        workspaceId: auth?.workspace?.id ?? '',
        name,
        format,
        text: layout,
      })
    },
    onSuccess: (template) => {
      void queryClient.invalidateQueries({ queryKey: layoutTemplateKeys.all })
      toast.success(t('plates.layouts.saved', { name: template.name }))
      setNaming(false)
      setName('')
    },
    onError: (e) => toast.error(e.message || t('plates.layouts.couldNotSave')),
  })

  const list = templates.data ?? []
  const canSave = layoutWellCount(layout) > 0 && format !== null

  if (list.length === 0 && !canSave) return null

  return (
    <div className="flex flex-wrap items-center gap-2" data-plate-layouts>
      {list.length > 0 ? (
        <Select
          aria-label={t('plates.layouts.startFrom')}
          className="max-w-64"
          value=""
          onChange={(e) => {
            const picked = list.find((item) => item.id === e.target.value)

            if (picked) onLayout(layoutTextOfTemplate(picked))
          }}
        >
          <option value="">{t('plates.layouts.startFrom')}</option>
          {list.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      ) : null}
      {naming ? (
        <>
          <Input
            aria-label={t('plates.layouts.name')}
            placeholder={t('plates.layouts.name')}
            className="max-w-56"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={!name.trim() || saved.isPending}
            onClick={() => saved.mutate()}
          >
            {t('plates.layouts.save')}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setNaming(false)}>
            {t('common.actions.cancel')}
          </Button>
        </>
      ) : canSave ? (
        <Button size="sm" onClick={() => setNaming(true)}>
          {t('plates.layouts.saveLayout')}
        </Button>
      ) : null}
    </div>
  )
}
