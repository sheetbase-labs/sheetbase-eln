import { useState } from 'react'
import { z } from 'zod'

import { FieldForm, readFieldValues } from '#/components/plugins/field-form'
import type { FieldValues } from '#/components/plugins/field-form'
import { Banner } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { t } from '#/copy'
import type { ExtensionPublisherDeclaration } from '#/lib/extensions/data-points'
import type { RunnerItem } from '#/lib/extensions/runner-points'

export type PublisherItem = RunnerItem<ExtensionPublisherDeclaration>

const sentSchema = z.object({
  message: z.string(),
  link: z.string().optional(),
  rows: z.number(),
})

const refusalSchema = z.object({
  error: z.object({ message: z.string().optional() }).optional(),
})

type Sent = z.infer<typeof sentSchema>

export function PublishDialog({
  publisher,
  datasetName,
  datasetId,
  onClose,
}: {
  publisher: PublisherItem
  datasetName: string
  datasetId: string
  onClose: () => void
}) {
  const declaration = publisher.declaration
  const [values, setValues] = useState<FieldValues>({})
  const [missing, setMissing] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [sent, setSent] = useState<Sent | null>(null)

  async function send() {
    setPending(true)
    setError(null)

    try {
      const parameters = readFieldValues(declaration.parameters, values)

      if (!parameters.ok) {
        setMissing(parameters.missing[0])

        return
      }

      setMissing(null)

      const response = await fetch(
        `/api/plugins/publish-dataset/${encodeURIComponent(datasetId)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            extensionKey: publisher.extensionKey,
            publisherId: publisher.id,
            parameters: parameters.input,
          }),
        },
      )

      if (!response.ok) {
        const refusal = refusalSchema.safeParse(
          await response.json().catch(() => null),
        )

        throw new Error(
          (refusal.success ? refusal.data.error?.message : undefined) ??
            t('plugins.publish.couldNotSend'),
        )
      }

      const parsed = sentSchema.safeParse(
        await response.json().catch(() => null),
      )

      if (!parsed.success) throw new Error(t('plugins.publish.couldNotSend'))

      setSent(parsed.data)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause
          : new Error(t('plugins.publish.couldNotSend')),
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('plugins.publish.title', { name: declaration.title })}
          description={t('plugins.publish.where', {
            dataset: datasetName,
            hosts: declaration.hosts.join(', '),
            plugin: publisher.extensionName,
          })}
        />
        <DialogBody>
          <p className="m-0 text-body text-fg-muted">
            {declaration.description}
          </p>
          {declaration.parameters.length > 0 ? (
            <FieldForm
              fields={declaration.parameters}
              values={values}
              onChange={setValues}
              disabled={pending || Boolean(sent)}
            />
          ) : null}
          {missing ? (
            <p role="status" className="m-0 text-label text-danger-text">
              {t('plugins.import.needs', { name: missing })}
            </p>
          ) : null}
          {error ? (
            <Banner tone="bad" title={t('plugins.publish.notSent')}>
              {error.message}
            </Banner>
          ) : null}
          {sent ? (
            <Banner
              tone="info"
              title={t('plugins.publish.sent', { name: declaration.title })}
            >
              {sent.message}
              {sent.link ? (
                <>
                  {' '}
                  <a
                    href={sent.link}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link underline"
                  >
                    {t('plugins.publish.open')}
                  </a>
                </>
              ) : null}
            </Banner>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            {sent ? t('common.actions.close') : t('common.actions.cancel')}
          </Button>
          {sent ? null : (
            <Button
              type="button"
              variant="primary"
              disabled={pending}
              onClick={() => void send()}
            >
              {pending
                ? t('plugins.publish.sending')
                : t('plugins.publish.send')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
