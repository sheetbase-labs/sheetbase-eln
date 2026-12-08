import { t } from '#/copy'
import { useEffect, useRef, useState } from 'react'

import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Select } from '#/components/ui/select'
import { useDemoSigning } from '#/lib/demo-signing'
import {
  ASSURANCE_LEVEL_STATEMENT,
  SIGNATURE_MEANING_OPTIONS,
} from '#/lib/signatures'
import type { PostSubmissionSignatureMeaning } from '#/lib/signatures'

export interface ESignSubmitInput {
  meaning: PostSubmissionSignatureMeaning
  confirmation: string
  password: string
}

export interface ESignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode

  signingAs: string

  subject?: { revisionId?: string | null; digest?: string | null }

  meanings: readonly PostSubmissionSignatureMeaning[]

  initialMeaning?: PostSubmissionSignatureMeaning

  requireConfirmation?: boolean

  blocked?: React.ReactNode

  beforeYouSign?: React.ReactNode

  busy?: boolean
  errorMessage?: string | null
  submitLabel?: string

  cancelLabel?: string
  onSubmit: (input: ESignSubmitInput) => void
}

function useSignatureCredentials({
  open,
  blocked,
  requireConfirmation,
  busy,
  subject,
  signingAs,
}: Pick<ESignDialogProps, 'open' | 'blocked' | 'subject' | 'signingAs'> & {
  requireConfirmation: boolean
  busy: boolean
}) {
  const demo = useDemoSigning()
  const [confirmation, setConfirmation] = useState('')
  const [password, setPassword] = useState('')
  const passwordRef = useRef<HTMLInputElement>(null)
  const confirmationRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open && !blocked)
      (demo ? confirmationRef : passwordRef).current?.focus()
  }, [open, blocked, demo])

  const confirmationMatches =
    confirmation.trim().toLowerCase() === signingAs.trim().toLowerCase()

  const digestMissing = subject !== undefined && !subject.digest
  const mustConfirm = requireConfirmation || demo

  const canSubmit =
    !busy &&
    !blocked &&
    (demo || Boolean(password)) &&
    (!mustConfirm || confirmationMatches) &&
    !digestMissing

  const reset = () => {
    setConfirmation('')
    setPassword('')
  }

  return {
    demo,
    confirmation,
    setConfirmation,
    password,
    setPassword,
    passwordRef,
    confirmationRef,
    mustConfirm,
    canSubmit,
    reset,
  }
}

function useSignatureMeaning({
  meanings,
  initialMeaning,
}: Pick<ESignDialogProps, 'meanings' | 'initialMeaning'>) {
  const fallbackMeaning =
    meanings.length > 0 ? meanings[0] : 'reviewed-and-approved'

  const [meaning, setMeaning] = useState<PostSubmissionSignatureMeaning>(
    initialMeaning ?? fallbackMeaning,
  )

  const allowedMeanings = new Set(meanings)
  const firstMeaning = meanings.at(0)

  if (!allowedMeanings.has(meaning) && firstMeaning) setMeaning(firstMeaning)

  const selected =
    SIGNATURE_MEANING_OPTIONS.find((option) => option.value === meaning) ??
    SIGNATURE_MEANING_OPTIONS[0]

  return {
    meaning,
    setMeaning,
    allowedMeanings,
    selected,
    reset: () => setMeaning(initialMeaning ?? fallbackMeaning),
  }
}

export function ESignDialog({
  open,
  onOpenChange,
  title,
  description,
  signingAs,
  subject,
  meanings,
  initialMeaning,
  requireConfirmation = true,
  blocked,
  beforeYouSign,
  busy = false,
  errorMessage = null,
  submitLabel = t('notebook.eSignDialog.sign'),
  cancelLabel = t('common.actions.cancel'),
  onSubmit,
}: ESignDialogProps) {
  const {
    meaning,
    setMeaning,
    selected,
    reset: resetMeaning,
  } = useSignatureMeaning({ meanings, initialMeaning })

  const {
    demo,
    confirmation,
    setConfirmation,
    password,
    setPassword,
    passwordRef,
    confirmationRef,
    mustConfirm,
    canSubmit,
    reset: resetCredentials,
  } = useSignatureCredentials({
    open,
    blocked,
    requireConfirmation,
    busy,
    subject,
    signingAs,
  })

  const reset = () => {
    resetCredentials()
    resetMeaning()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent
        initialFocus={demo ? confirmationRef : passwordRef}
        className="w-[min(560px,calc(100vw-32px))]"
      >
        <DialogHeader title={title} description={description} />
        {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- the dialog signs through onSubmit, never a native form post */}
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()

            if (!canSubmit) return
            const enteredPassword = password

            setPassword('')
            onSubmit({ meaning, confirmation, password: enteredPassword })
          }}
        >
          <DialogBody>
            {blocked ?? (
              <SignFields
                beforeYouSign={beforeYouSign}
                subject={subject}
                demo={demo}
                passwordRef={passwordRef}
                confirmationRef={confirmationRef}
                password={password}
                setPassword={setPassword}
                confirmation={confirmation}
                setConfirmation={setConfirmation}
                mustConfirm={mustConfirm}
                signingAs={signingAs}
                meanings={meanings}
                meaning={meaning}
                setMeaning={setMeaning}
                meaningDescription={selected.description}
              />
            )}
            {errorMessage ? <Notice tone="bad">{errorMessage}</Notice> : null}
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button type="button" />}>
              {blocked ? t('common.actions.close') : cancelLabel}
            </DialogClose>
            {!blocked ? (
              <Button variant="primary" type="submit" disabled={!canSubmit}>
                {busy ? t('notebook.eSignDialog.signing') : submitLabel}
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MeaningPicker({
  meanings,
  meaning,
  onChange,
  description,
}: {
  meanings: readonly PostSubmissionSignatureMeaning[]
  meaning: PostSubmissionSignatureMeaning
  onChange: (meaning: PostSubmissionSignatureMeaning) => void
  description: string
}) {
  const allowed = new Set(meanings)

  return (
    <>
      {meanings.length > 0 ? (
        <Field label={t('notebook.eSignDialog.signatureMeaningLabel')}>
          <Select
            aria-label={t('notebook.eSignDialog.signatureMeaningLabel')}
            value={meaning}
            onChange={(event) => {
              const chosen = meanings.find(
                (value) => value === event.target.value,
              )

              if (chosen) onChange(chosen)
            }}
          >
            {SIGNATURE_MEANING_OPTIONS.filter((option) =>
              allowed.has(option.value),
            ).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <p className="m-0 text-label text-fg-muted">{description}</p>
    </>
  )
}

function SignFields({
  beforeYouSign,
  subject,
  demo,
  passwordRef,
  confirmationRef,
  password,
  setPassword,
  confirmation,
  setConfirmation,
  mustConfirm,
  signingAs,
  meanings,
  meaning,
  setMeaning,
  meaningDescription,
}: Pick<ESignDialogProps, 'beforeYouSign' | 'subject' | 'signingAs'> & {
  demo: boolean
  passwordRef: React.RefObject<HTMLInputElement | null>
  confirmationRef: React.RefObject<HTMLInputElement | null>
  password: string
  setPassword: (value: string) => void
  confirmation: string
  setConfirmation: (value: string) => void
  mustConfirm: boolean
  meanings: readonly PostSubmissionSignatureMeaning[]
  meaning: PostSubmissionSignatureMeaning
  setMeaning: (meaning: PostSubmissionSignatureMeaning) => void
  meaningDescription: string
}) {
  return (
    <>
      {beforeYouSign}
      {subject && !subject.digest ? (
        <Notice tone="bad">
          {t('notebook.eSignDialog.versionUnavailable')}
        </Notice>
      ) : null}
      {demo ? (
        <Notice tone="info" title={t('notebook.eSignDialog.demoTitle')}>
          {t('notebook.eSignDialog.demoNotice')}
        </Notice>
      ) : (
        <Field
          label={t('notebook.eSignDialog.label')}
          hint={t('notebook.eSignDialog.hint')}
        >
          <Input
            ref={passwordRef}
            aria-label={t('notebook.eSignDialog.label')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
      )}
      <MeaningPicker
        meanings={meanings}
        meaning={meaning}
        onChange={setMeaning}
        description={meaningDescription}
      />
      {demo ? null : (
        <p className="m-0 text-label text-fg-muted">
          {ASSURANCE_LEVEL_STATEMENT.standard}
        </p>
      )}
      {mustConfirm ? (
        <Field label={t('notebook.eSignDialog.typeYourNameToLabel')}>
          <Input
            ref={confirmationRef}
            aria-label={t('notebook.eSignDialog.typeYourNameToLabel')}
            type="text"
            placeholder={signingAs}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
          />
        </Field>
      ) : null}
    </>
  )
}
