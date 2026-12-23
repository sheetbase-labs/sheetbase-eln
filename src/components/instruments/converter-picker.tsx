import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  addConverterParser,
  ConverterClientError,
  fetchConverters,
} from '#/lib/instrument-data/converter-client'
import { Card } from '#/components/ui/card'

export function ConverterPicker({
  instrumentId,
  canManage,
  onAdded,
}: {
  instrumentId: string
  canManage: boolean

  onAdded: (key: string) => void | Promise<void>
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [vendor, setVendor] = useState('')

  const converters = useQuery({
    queryKey: ['converters'],
    queryFn: fetchConverters,
    enabled: open,
    staleTime: 10 * 60_000,
    retry: false,
  })

  const add = useMutation({
    mutationFn: () => addConverterParser({ vendor, instrumentId }),
    onSuccess: async (created) => {
      toast.success(t('quality.instrumentData.picker.added'))
      await queryClient.invalidateQueries({ queryKey: ['converters'] })
      await onAdded(created.key)
      setOpen(false)
      setVendor('')
    },
    onError: (error) =>
      toast.error(
        error instanceof ConverterClientError && error.code === 'not_permitted'
          ? t('quality.instrumentData.picker.needsAccess')
          : t('quality.instrumentData.picker.couldNotAdd'),
      ),
  })

  if (!canManage) return null

  if (!open) {
    return (
      <div>
        <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>
          {t('quality.instrumentData.picker.add')}
        </Button>
      </div>
    )
  }

  const unavailable =
    converters.error instanceof ConverterClientError &&
    converters.error.code === 'converter_unavailable'

  const techniques = [
    ...new Set((converters.data ?? []).map((entry) => entry.technique)),
  ].sort()

  return (
    <Card className="flex flex-col gap-2">
      <p className="m-0 text-label text-fg-muted">
        {t('quality.instrumentData.picker.body')}
      </p>
      {converters.isPending ? (
        <p role="status" className="m-0 text-label text-fg-muted">
          {t('quality.instrumentData.picker.loading')}
        </p>
      ) : converters.isError ? (
        <Notice tone="bad">
          {unavailable
            ? t('quality.instrumentData.picker.unavailable')
            : t('quality.instrumentData.picker.couldNotAdd')}
        </Notice>
      ) : (
        <Field label={t('quality.instrumentData.picker.software')}>
          <Select
            value={vendor}
            onChange={(event) => setVendor(event.target.value)}
          >
            <option value="">
              {t('quality.instrumentData.picker.choose')}
            </option>
            {techniques.map((technique) => (
              <optgroup key={technique} label={technique}>
                {converters.data
                  .filter((entry) => entry.technique === technique)
                  .map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!vendor || add.isPending}
          onClick={() => add.mutate()}
        >
          {add.isPending
            ? t('quality.instrumentData.picker.saving')
            : t('quality.instrumentData.picker.save')}
        </Button>
        <Button variant="quiet" size="sm" onClick={() => setOpen(false)}>
          {t('common.actions.cancel')}
        </Button>
      </div>
    </Card>
  )
}
