import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { ESignDialog } from '#/components/notebook/e-sign-dialog'
import { PreSignSummary } from '#/components/review/pre-sign-summary'
import type { PreSignInput } from '#/components/review/pre-sign-summary'
import type { RevisionWire } from '#/lib/notebook-data'
import type { PostSubmissionSignatureMeaning } from '#/lib/signatures'
import { t } from '#/copy'

export function SignatureDialog({
  open,
  onOpenChange,
  revision,
  integrityDigest,
  meanings,
  requestedMeaning,
  currentUserName,
  signing,
  error,
  cancelLabel,
  preSign,
  approving = false,
  hideTrigger = false,
  onConfirm,
}: {
  hideTrigger?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  revision: RevisionWire
  integrityDigest: string | null
  meanings: PostSubmissionSignatureMeaning[]
  requestedMeaning?: PostSubmissionSignatureMeaning
  currentUserName: string
  signing: boolean
  error: string | null

  cancelLabel?: string

  preSign?: PreSignInput | null

  approving?: boolean
  onConfirm: (
    meaning: PostSubmissionSignatureMeaning,
    confirmation: string,
    password: string,
  ) => void
}) {
  const initialMeaning =
    requestedMeaning && meanings.includes(requestedMeaning)
      ? requestedMeaning
      : meanings.includes('reviewed-and-approved')
        ? 'reviewed-and-approved'
        : (meanings[0] ?? 'reviewed-and-approved')

  return (
    <>
      {hideTrigger ? null : (
        <Button className="w-full" onClick={() => onOpenChange(true)}>
          <Icon name="edit" size={14} aria-hidden />
          {t('projects.signDialog.trigger')}
        </Button>
      )}
      <ESignDialog
        open={open}
        onOpenChange={onOpenChange}
        title={
          approving
            ? t('projects.signDialog.approveTitle')
            : t('projects.signDialog.title')
        }
        description={
          <>
            {approving
              ? t('projects.signDialog.approveDescription')
              : t('projects.signDialog.description')}
            {revision.reason && revision.reason !== 'submit' ? (
              <>
                {' '}
                {t('projects.signDialog.reason', { reason: revision.reason })}
              </>
            ) : null}
          </>
        }
        signingAs={currentUserName}
        subject={{ revisionId: revision.id, digest: integrityDigest }}
        meanings={meanings}
        initialMeaning={initialMeaning}
        busy={signing}
        errorMessage={error}
        cancelLabel={cancelLabel}
        beforeYouSign={preSign ? <PreSignSummary input={preSign} /> : undefined}
        onSubmit={({ meaning, confirmation, password }) =>
          onConfirm(meaning, confirmation, password)
        }
      />
    </>
  )
}
