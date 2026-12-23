import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { OntologyTermSearch } from '#/components/open-data/ontology-terms'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { Textarea } from '#/components/ui/textarea'
import type { DataClient } from '#/lib/data-client'
import { fetchOntologySettings, openDataKeys } from '#/lib/open-data/client'
import type { OntologyTermHit } from '#/lib/open-data/client'
import {
  LIST_KEY_PATTERN,
  addTerm,
  createTermList,
  inputFromTerm,
  keyFromLabel,
  setTermListArchived,
  setTermRetired,
  termProblem,
  updateTerm,
  updateTermList,
  EMPTY_TERM_INPUT,
} from '#/lib/term-lists'
import type { SharedTerm, SharedTermList, TermInput } from '#/lib/term-lists'
import { SectionHeading } from '#/components/ui/section-heading'
import { t } from '#/copy'

const errorText = (error: Error | null, fallback: string) =>
  error?.message ? error.message : fallback

function listFormProblem(
  label: string,
  key: string,
  isNew: boolean,
): 'label' | 'key' | null {
  if (label.trim() === '') return 'label'

  return isNew && !LIST_KEY_PATTERN.test(key) ? 'key' : null
}

function FlipButton({
  pending,
  on,
  onLabel,
  offLabel,
  onClick,
}: {
  pending: boolean
  on: boolean
  onLabel: string
  offLabel: string
  onClick: () => void
}) {
  return (
    <Button type="button" disabled={pending} onClick={onClick}>
      {on ? onLabel : offLabel}
    </Button>
  )
}

function FormFooter({
  error,
  fallback,
  canManage,
  blocked,
  saving,
  saveLabel,
  hint,
  onCancel,
  children,
}: {
  error: Error | null
  fallback: string
  canManage: boolean
  blocked: boolean
  saving: boolean
  saveLabel: string
  hint: string | null
  onCancel: () => void
  children: ReactNode
}) {
  return (
    <>
      {error ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {errorText(error, fallback)}
        </p>
      ) : null}
      {canManage ? (
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" disabled={blocked}>
            {saving ? t('common.states.saving') : saveLabel}
          </Button>
          <Button type="button" onClick={onCancel}>
            {t('settings.termListsPanel.cancel')}
          </Button>
          <span className="flex-1" />
          {children}
        </div>
      ) : (
        <Muted>{t('settings.termListsPanel.readOnly')}</Muted>
      )}
      {hint ? <Muted>{hint}</Muted> : null}
    </>
  )
}

export function ListForm({
  list,
  canManage,
  client,
  onSaved,
  onCancel,
}: {
  list: SharedTermList | null
  canManage: boolean
  client: DataClient
  onSaved: (key: string) => void
  onCancel: () => void
}) {
  const [label, setLabel] = useState(list?.label ?? '')
  const [key, setKey] = useState(list?.key ?? '')
  const keyTouched = useRef(false)
  const [description, setDescription] = useState(list?.description ?? '')

  const problem = listFormProblem(label, key, !list)

  const save = useMutation({
    mutationFn: () =>
      list
        ? updateTermList(client, list.id, { label, description })
        : createTermList(client, { key, label, description }),
    onSuccess: () => {
      toast.success(t('settings.termListsPanel.listSaved'))
      onSaved(list?.key ?? key)
    },
  })

  const archive = useMutation({
    mutationFn: () =>
      list
        ? setTermListArchived(client, list.id, list.lifecycle === 'active')
        : Promise.resolve(),
    onSuccess: () => onSaved(list?.key ?? key),
  })

  const error = save.error ?? archive.error

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (!problem && canManage) save.mutate()
      }}
    >
      <SectionHeading level="group">
        {list ? list.label : t('settings.termListsPanel.newList')}
      </SectionHeading>
      <Field label={t('settings.termListsPanel.name')}>
        <Input
          value={label}
          disabled={!canManage}
          placeholder={t('settings.termListsPanel.namePlaceholder')}
          onChange={(e) => {
            setLabel(e.target.value)

            if (!list && !keyTouched.current)
              setKey(keyFromLabel(e.target.value))
          }}
        />
      </Field>
      <Field
        label={t('settings.termListsPanel.key')}
        hint={t('settings.termListsPanel.keyHint')}
      >
        <Input
          className="mono"
          value={key}
          disabled={!canManage || Boolean(list)}
          onChange={(e) => {
            keyTouched.current = true
            setKey(e.target.value)
          }}
        />
      </Field>
      <Field label={t('settings.termListsPanel.description')}>
        <Textarea
          value={description}
          disabled={!canManage}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      {problem && label !== '' ? (
        <Muted role="alert">
          {t(`settings.termListsPanel.listProblem.${problem}`)}
        </Muted>
      ) : null}
      <FormFooter
        error={error}
        fallback={t('settings.termListsPanel.listFailed')}
        canManage={canManage}
        blocked={Boolean(problem) || save.isPending}
        saving={save.isPending}
        saveLabel={t('settings.termListsPanel.saveList')}
        onCancel={onCancel}
        hint={list ? t('settings.termListsPanel.archiveHint') : null}
      >
        {list ? (
          <FlipButton
            pending={archive.isPending}
            on={list.lifecycle === 'active'}
            onLabel={t('settings.termListsPanel.archive')}
            offLabel={t('settings.termListsPanel.restore')}
            onClick={() => archive.mutate()}
          />
        ) : null}
      </FormFooter>
    </form>
  )
}

function PublicTermField({
  workspaceId,
  client,
  input,
  disabled,
  onChange,
}: {
  workspaceId: string
  client: DataClient
  input: TermInput
  disabled: boolean
  onChange: (patch: Partial<TermInput>) => void
}) {
  const [finding, setFinding] = useState(false)

  const settings = useQuery({
    queryKey: openDataKeys.ontology(workspaceId),
    queryFn: () => fetchOntologySettings(client, workspaceId),
  })

  const lookupOn = settings.data?.enabled === true

  const pick = (hit: OntologyTermHit) => {
    onChange({
      ontology: hit.ontology,
      iri: hit.iri,
      shortForm: hit.shortForm ?? '',
      ontologyLabel: hit.label,
    })
    setFinding(false)
  }

  if (input.iri !== '' && (lookupOn || input.ontologyLabel !== '')) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-body">
          <a
            href={input.iri}
            target="_blank"
            rel="noreferrer"
            title={input.iri}
            className="min-w-0 truncate"
          >
            {input.ontologyLabel || input.shortForm || input.iri}
          </a>
          <span className="text-label text-fg-muted">{input.ontology}</span>
          {disabled ? null : (
            <Button
              size="sm"
              variant="quiet"
              className="ml-auto"
              onClick={() =>
                onChange({
                  ontology: '',
                  iri: '',
                  shortForm: '',
                  ontologyLabel: '',
                })
              }
            >
              {t('settings.termListsPanel.publicTermRemove')}
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (lookupOn && !disabled) {
    return finding ? (
      <OntologyTermSearch onPick={pick} onCancel={() => setFinding(false)} />
    ) : (
      <div className="flex flex-col gap-1.5">
        <Muted>{t('settings.termListsPanel.publicTermNone')}</Muted>
        <div>
          <Button size="sm" icon="search" onClick={() => setFinding(true)}>
            {t('settings.termListsPanel.publicTermFind')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {disabled ? null : (
        <Muted>{t('settings.termListsPanel.publicTermManual')}</Muted>
      )}
      <Field label={t('settings.termListsPanel.publicTermSource')}>
        <Input
          className="mono"
          value={input.ontology}
          disabled={disabled}
          placeholder={t('settings.termListsPanel.publicTermSourcePlaceholder')}
          onChange={(e) => onChange({ ontology: e.target.value })}
        />
      </Field>
      <Field label={t('settings.termListsPanel.publicTermIri')}>
        <Input
          className="mono"
          value={input.iri}
          disabled={disabled}
          placeholder={t('settings.termListsPanel.publicTermIriPlaceholder')}
          onChange={(e) => onChange({ iri: e.target.value })}
        />
      </Field>
      <Field label={t('settings.termListsPanel.publicTermName')}>
        <Input
          value={input.ontologyLabel}
          disabled={disabled}
          onChange={(e) => onChange({ ontologyLabel: e.target.value })}
        />
      </Field>
    </div>
  )
}

export function TermForm({
  workspaceId,
  list,
  term,
  canManage,
  client,
  onSaved,
  onCancel,
}: {
  workspaceId: string
  list: SharedTermList
  term: SharedTerm | null
  canManage: boolean
  client: DataClient
  onSaved: () => void
  onCancel: () => void
}) {
  const [input, setInput] = useState<TermInput>(() =>
    term ? inputFromTerm(term) : EMPTY_TERM_INPUT,
  )

  const keyTouched = useRef(false)
  const set = (patch: Partial<TermInput>) => setInput({ ...input, ...patch })
  const problem = termProblem(input, !term)

  const save = useMutation({
    mutationFn: () =>
      term
        ? updateTerm(client, term.id, term, input)
        : addTerm(client, list.id, input),
    onSuccess: () => {
      toast.success(t('settings.termListsPanel.termSaved'))
      onSaved()
    },
  })

  const retire = useMutation({
    mutationFn: () =>
      term
        ? setTermRetired(client, term.id, term.lifecycle === 'active')
        : Promise.resolve(),
    onSuccess: onSaved,
  })

  const error = save.error ?? retire.error

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (!problem && canManage) save.mutate()
      }}
    >
      <SectionHeading level="group">
        {term ? term.label : t('settings.termListsPanel.newTerm')}
      </SectionHeading>
      <Field label={t('settings.termListsPanel.termName')}>
        <Input
          value={input.label}
          disabled={!canManage}
          onChange={(e) => {
            const label = e.target.value

            if (!term && !keyTouched.current)
              set({ label, key: keyFromLabel(label) })
            else set({ label })
          }}
        />
      </Field>
      <Field
        label={t('settings.termListsPanel.termKey')}
        hint={t('settings.termListsPanel.termKeyHint')}
      >
        <Input
          className="mono"
          value={input.key}
          disabled={!canManage || Boolean(term)}
          onChange={(e) => {
            keyTouched.current = true
            set({ key: e.target.value })
          }}
        />
      </Field>
      <Field label={t('settings.termListsPanel.termDescription')}>
        <Textarea
          value={input.description}
          disabled={!canManage}
          rows={2}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-label font-medium text-fg">
          {t('settings.termListsPanel.publicTerm')}
        </span>
        <PublicTermField
          workspaceId={workspaceId}
          client={client}
          input={input}
          disabled={!canManage}
          onChange={set}
        />
      </div>
      {problem && (input.label !== '' || input.iri !== '') ? (
        <Muted role="alert">
          {t(`settings.termListsPanel.problem.${problem}`)}
        </Muted>
      ) : null}
      <FormFooter
        error={error}
        fallback={t('settings.termListsPanel.termFailed')}
        canManage={canManage}
        blocked={Boolean(problem) || save.isPending}
        saving={save.isPending}
        saveLabel={t('settings.termListsPanel.saveTerm')}
        onCancel={onCancel}
        hint={term ? t('settings.termListsPanel.retireHint') : null}
      >
        {term ? (
          <FlipButton
            pending={retire.isPending}
            on={term.lifecycle === 'active'}
            onLabel={t('settings.termListsPanel.retire')}
            offLabel={t('settings.termListsPanel.unretire')}
            onClick={() => retire.mutate()}
          />
        ) : null}
      </FormFooter>
    </form>
  )
}
