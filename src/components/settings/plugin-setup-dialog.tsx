import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  PreviewTable,
  ResultTable,
} from '#/components/settings/setup-file-panel'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Skeleton } from '#/components/ui/skeleton'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  applyPluginSetup,
  defaultSetupDecisions,
  pluginSetupQueryKey,
  previewPluginSetup,
} from '#/lib/plugin-setup'
import type { PluginSetupInfo } from '#/lib/plugin-setup'
import { resultNote } from '#/lib/setup-file'
import type { SetupChoice, SetupDecisions, SetupResult } from '#/lib/setup-file'

const defaultClient = createDataClient()

export type PluginSetupTarget = Pick<
  PluginSetupInfo,
  'extensionId' | 'name' | 'version'
>

export function PluginSetupDialog({
  target,
  onClose,
  client = defaultClient,
}: {
  target: PluginSetupTarget | null
  onClose: () => void
  client?: DataClient
}) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="w-[min(760px,calc(100vw-32px))]">
        {target ? (
          <PluginSetupBody target={target} onClose={onClose} client={client} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function PluginSetupBody({
  target,
  onClose,
  client,
}: {
  target: PluginSetupTarget
  onClose: () => void
  client: DataClient
}) {
  const queryClient = useQueryClient()
  const [decisions, setDecisions] = useState<SetupDecisions>({})
  const [result, setResult] = useState<SetupResult | null>(null)

  const preview = useQuery({
    queryKey: [...pluginSetupQueryKey, 'preview', target.extensionId],
    queryFn: () => previewPluginSetup(client, target.extensionId),
    gcTime: 0,
  })

  const plan = preview.data?.preview

  useEffect(() => {
    if (plan?.ok) setDecisions(defaultSetupDecisions(plan))
  }, [plan])

  const apply = useMutation({
    mutationFn: () => applyPluginSetup(client, target.extensionId, decisions),
    onSuccess: (done) => {
      setResult(done)
      void queryClient.invalidateQueries()
      toast(resultNote(done).replace('Setup imported', target.name))
    },
    onError: () => toast.error(t('plugins.admin.setup.failed')),
  })

  return (
    <>
      <DialogHeader
        title={t('plugins.admin.setup.title', { name: target.name })}
        description={t('plugins.admin.setup.intro', {
          version: target.version,
        })}
      />
      <DialogBody>
        {preview.isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {preview.isError ? (
          <Notice tone="bad">{t('plugins.admin.setup.loadFailed')}</Notice>
        ) : null}
        {plan && !plan.ok ? (
          <Notice tone="bad">
            {plan.problem ?? t('plugins.admin.setup.loadFailed')}
          </Notice>
        ) : null}
        {plan?.ok && !result ? (
          <PreviewTable
            preview={plan}
            decisions={decisions}
            onDecide={(key: string, choice: SetupChoice) =>
              setDecisions((current) => ({ ...current, [key]: choice }))
            }
            applying={apply.isPending}
            onApply={() => apply.mutate()}
            applyLabel={t('plugins.admin.setup.apply')}
            applyingLabel={t('plugins.admin.setup.applying')}
          />
        ) : null}
        {result ? <ResultTable result={result} client={client} /> : null}
        <p className="text-caption text-fg-muted">
          {t('plugins.admin.setup.staysNote')}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          {result
            ? t('settings.setupFile.done')
            : t('plugins.admin.setup.later')}
        </Button>
      </DialogFooter>
    </>
  )
}
