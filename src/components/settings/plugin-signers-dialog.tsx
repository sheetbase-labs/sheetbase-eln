import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { Field, Input } from '#/components/ui/input'
import { SectionHeading } from '#/components/ui/section-heading'
import { Skeleton } from '#/components/ui/skeleton'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  addTrustedKey,
  loadPluginTrust,
  pluginTrustQueryKey,
  removeTrustedKey,
} from '#/lib/extensions/trust-client'
import type { PluginTrustView, SignerRow } from '#/lib/extensions/trust-client'

/** Rows of the signers a lab trusts. A lab's own key can be removed; the install's own can't. */
export function PluginSignerList({
  signers,
  onRemove,
}: {
  signers: SignerRow[]
  onRemove: (signer: SignerRow) => void
}) {
  if (signers.length === 0)
    return (
      <p className="text-body text-fg-muted">
        {t('plugins.admin.signers.none')}
      </p>
    )

  return (
    <ul className="flex flex-col divide-y divide-border">
      {signers.map((signer) => (
        <li
          key={signer.keyId}
          className="flex items-center justify-between gap-3 py-2"
        >
          <div className="min-w-0">
            <div className="truncate text-body font-medium text-fg">
              {signer.name}
            </div>
            <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-faint">
              <span>{signer.keyId}</span>
              <Status tone={signer.source === 'lab' ? 'ok' : 'draft'}>
                {signer.source === 'lab'
                  ? t('plugins.admin.signers.lab')
                  : t('plugins.admin.signers.app')}
              </Status>
            </p>
          </div>
          {signer.source === 'lab' ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onRemove(signer)}
            >
              {t('plugins.admin.signers.remove')}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

export function PluginSignersDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [publicKey, setPublicKey] = useState('')
  const [removing, setRemoving] = useState<SignerRow | null>(null)

  const trust = useQuery({
    queryKey: pluginTrustQueryKey,
    queryFn: loadPluginTrust,
    enabled: open,
  })

  // A read that started before the write can still be on its way. Asking for
  // a refetch while a first read is pending just joins it, so its pre-write
  // answer (no signers) would stand. Drop what is in flight, show the stored
  // result at once, then read again.
  const settle = async (change: (signers: SignerRow[]) => SignerRow[]) => {
    await queryClient.cancelQueries({ queryKey: pluginTrustQueryKey })
    queryClient.setQueriesData<PluginTrustView>(
      { queryKey: pluginTrustQueryKey },
      (view) => (view ? { ...view, signers: change(view.signers) } : view),
    )
    await queryClient.invalidateQueries({ queryKey: pluginTrustQueryKey })
  }

  const add = useMutation({
    mutationFn: () => addTrustedKey(name.trim(), publicKey.trim()),
    onSuccess: async (added) => {
      setName('')
      setPublicKey('')
      await settle((signers) => [
        ...signers.filter((signer) => signer.keyId !== added.keyId),
        {
          keyId: added.keyId,
          name: added.name,
          source: 'lab',
          addedAt: new Date().toISOString(),
        },
      ])
      toast(t('plugins.admin.signers.added'))
    },
    onError: () => toast.error(t('plugins.admin.signers.addFailed')),
  })

  const remove = useMutation({
    mutationFn: (signer: SignerRow) => removeTrustedKey(signer.keyId),
    onSuccess: async (_result, signer) => {
      setRemoving(null)
      await settle((signers) =>
        signers.filter((entry) => entry.keyId !== signer.keyId),
      )
      toast(t('plugins.admin.signers.removed'))
    },
    onError: () => toast.error(t('plugins.admin.signers.removeFailed')),
  })

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[min(640px,calc(100vw-32px))]">
          <DialogHeader
            title={t('plugins.admin.signers.title')}
            description={t('plugins.admin.signers.intro')}
          />
          <DialogBody>
            {trust.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <PluginSignerList
                signers={trust.data?.signers ?? []}
                onRemove={setRemoving}
              />
            )}
            <SectionHeading as="h3" level="small">
              {t('plugins.admin.signers.addTitle')}
            </SectionHeading>
            <Field label={t('plugins.admin.signers.name')}>
              <Input
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field
              label={t('plugins.admin.signers.publicKey')}
              hint={t('plugins.admin.signers.publicKeyHint')}
            >
              <Input
                value={publicKey}
                onChange={(event) => setPublicKey(event.target.value)}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              {t('plugins.admin.signers.close')}
            </Button>
            <Button
              type="button"
              disabled={!name.trim() || !publicKey.trim() || add.isPending}
              onClick={() => add.mutate()}
            >
              {t('plugins.admin.signers.add')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => {
          if (!next) setRemoving(null)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('plugins.admin.signers.removeTitle', {
                name: removing?.name ?? '',
              })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('plugins.admin.signers.removeBody')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel disabled={remove.isPending}>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing)}
            >
              {t('plugins.admin.signers.removeConfirm')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </>
  )
}
