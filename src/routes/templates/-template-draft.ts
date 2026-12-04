import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '#/components/ui/sonner'
import {
  templateDataQueryKeys,
  useTemplate,
} from '#/components/templates/templates-data'
import type { TemplatePart } from '#/components/templates/template-parts'
import { createNotebookTemplateVersion } from '#/lib/notebook-template-data'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import type { ParameterValueType, Parameter } from '#/lib/parameter'
import { notebookTemplateConfigurationSchema } from '#/lib/notebook-template'
import type {
  NotebookTemplateConfiguration,
  NotebookTemplatePlacement,
} from '#/lib/notebook-template'
import { t } from '#/copy'

type ScalarValueType = ParameterValueType

function withOrders(
  placements: NotebookTemplatePlacement[],
): NotebookTemplatePlacement[] {
  return placements.map((placement, index) => ({
    ...placement,
    order: index + 1,
  }))
}

export interface TemplateSettingTarget {
  placementId: string
  definitionParameterId: string
}

export function parameterDefaultFromText(
  valueType: ScalarValueType,
  text: string,
): string | number | boolean | undefined {
  const trimmed = text.trim()

  if (trimmed === '') return undefined

  if (valueType === 'integer' || valueType === 'decimal') {
    const value = Number(trimmed)

    return Number.isFinite(value) ? value : trimmed
  }

  if (valueType === 'boolean') return trimmed === 'true'

  return trimmed
}

export function defaultAsText(value: Parameter['defaultValue']): string {
  return value === undefined ? '' : JSON.stringify(value).replace(/^"|"$/g, '')
}

export interface TemplateDraft {
  draft: NotebookTemplateConfiguration | null
  saveError: string | null
  saving: boolean

  placements: NotebookTemplatePlacement[]

  editPlacements: NotebookTemplatePlacement[]
  parts: TemplatePart[]
  startEditing: () => void
  stopEditing: () => void
  saveDraft: () => void
  movePlacement: (index: number, delta: number) => void
  setPlacementPart: (id: string, partId: string | null) => void
  removePlacement: (id: string) => void
  addSection: (key: string, label: string) => void
  addParameter: (input: {
    key: string
    label: string
    required: boolean
    valueType: ScalarValueType

    defaultText?: string
    feeds?: TemplateSettingTarget | null
    constraints?: Parameter['constraints']
  }) => void
  removeParameter: (id: string) => void

  setParameterDefault: (id: string, text: string) => void

  setParameterFeeds: (id: string, target: TemplateSettingTarget | null) => void
  setParts: (next: TemplatePart[]) => void
  setSignOff: (on: boolean) => void

  edit: (
    change: (
      config: NotebookTemplateConfiguration,
    ) => NotebookTemplateConfiguration,
  ) => void
}

export function useTemplateDraft(
  templateId: string,
  version: NotebookTemplateVersion | undefined,
): TemplateDraft {
  const queryClient = useQueryClient()
  const template = useTemplate(templateId)
  const revision = template.data?.revision
  const [draft, setDraft] = useState<NotebookTemplateConfiguration | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const config = version?.configuration

  const placements = config
    ? [...config.placements].sort((a, b) => a.order - b.order)
    : []

  const save = useMutation({
    mutationFn: (configuration: NotebookTemplateConfiguration) => {
      if (revision === undefined)
        throw new Error(
          t('library.templates.overview.theTemplateIsStillLoading'),
        )

      return createNotebookTemplateVersion(templateId, revision, configuration)
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<NotebookTemplateVersion[]>(
        templateDataQueryKeys.versions(templateId),
        (current) =>
          [...(current ?? []).filter((v) => v.id !== saved.id), saved].sort(
            (a, b) => a.version - b.version,
          ),
      )
      void queryClient.invalidateQueries({
        queryKey: templateDataQueryKeys.versions(templateId),
      })
      void queryClient.invalidateQueries({
        queryKey: templateDataQueryKeys.template(templateId),
      })
      setDraft(null)
      setSaveError(null)
      toast(
        t('library.templates.overview.savedAsV', { version: saved.version }),
        {
          description: t('library.templates.overview.itStaysADraftUntil'),
        },
      )
    },
    onError: (error) => {
      setSaveError(
        error instanceof Error
          ? error.message
          : t('library.templates.overview.couldNotSaveTheNew'),
      )
    },
  })

  const startEditing = () => {
    if (!config) return
    setSaveError(null)
    setDraft(structuredClone(config))
  }

  const stopEditing = () => {
    setDraft(null)
    setSaveError(null)
  }

  const editPlacements = draft
    ? [...draft.placements].sort((a, b) => a.order - b.order)
    : []

  const applyPlacements = (next: NotebookTemplatePlacement[]) => {
    if (!draft) return
    setDraft({ ...draft, placements: withOrders(next) })
  }

  const movePlacement = (index: number, delta: number) => {
    const target = index + delta

    if (target < 0 || target >= editPlacements.length) return

    const next = [...editPlacements]
    const moved = next[index]
    next[index] = next[target]
    next[target] = moved
    applyPlacements(next)
  }

  const parts = draft ? (draft.parts ?? []) : (config?.parts ?? [])

  const setParts = (next: TemplatePart[]) => {
    if (!draft) return

    const ids = new Set(next.map((part) => part.id))
    const { parts: _old, ...rest } = draft
    const nextDraft: NotebookTemplateConfiguration = { ...rest }

    if (next.length) nextDraft.parts = next

    setDraft({
      ...nextDraft,

      placements: draft.placements.map((placement) =>
        placement.kind !== 'section_placeholder' &&
        placement.partId &&
        !ids.has(placement.partId)
          ? { ...placement, partId: undefined }
          : placement,
      ),
    })
  }

  const setPlacementPart = (id: string, partId: string | null) => {
    if (!draft) return

    setDraft({
      ...draft,
      placements: draft.placements.map((placement) =>
        placement.id === id && placement.kind !== 'section_placeholder'
          ? { ...placement, partId: partId ?? undefined }
          : placement,
      ),
    })
  }

  const addSection = (key: string, label: string) => {
    if (!draft) return

    const placement: NotebookTemplatePlacement = {
      id: crypto.randomUUID(),
      kind: 'section_placeholder',
      order: editPlacements.length + 1,
      key,
      label,
    }

    setDraft({
      ...draft,
      placements: withOrders([...editPlacements, placement]),
    })
  }

  const withFeeds = (
    placementsIn: NotebookTemplatePlacement[],
    parameterId: string,
    target: TemplateSettingTarget | null,
  ): NotebookTemplatePlacement[] =>
    placementsIn.map((placement) => {
      if (placement.kind !== 'sheet') return placement

      const kept = placement.parameterMappings.filter(
        (mapping) =>
          mapping.templateParameterId !== parameterId &&
          !(
            target &&
            target.placementId === placement.id &&
            mapping.definitionParameterId === target.definitionParameterId
          ),
      )

      return {
        ...placement,
        parameterMappings:
          target && target.placementId === placement.id
            ? [
                ...kept,
                {
                  templateParameterId: parameterId,
                  definitionParameterId: target.definitionParameterId,
                },
              ]
            : kept,
      }
    })

  const addParameter: TemplateDraft['addParameter'] = (input) => {
    if (!draft) return

    const parameter: Parameter = {
      id: crypto.randomUUID(),
      key: input.key,
      label: input.label,
      required: input.required,
      type: { kind: 'scalar', valueType: input.valueType },
      constraints: input.constraints ?? {},
    }

    const defaultValue = parameterDefaultFromText(
      input.valueType,
      input.defaultText ?? '',
    )

    if (defaultValue !== undefined) parameter.defaultValue = defaultValue

    setDraft({
      ...draft,
      parameters: [...draft.parameters, parameter],
      placements: input.feeds
        ? withFeeds(draft.placements, parameter.id, input.feeds)
        : draft.placements,
    })
  }

  const removeParameter = (id: string) => {
    if (!draft) return

    setDraft({
      ...draft,
      parameters: draft.parameters.filter((parameter) => parameter.id !== id),

      placements: withFeeds(draft.placements, id, null),
    })
  }

  const setParameterDefault = (id: string, text: string) => {
    if (!draft) return

    setDraft({
      ...draft,
      parameters: draft.parameters.map((parameter) => {
        if (parameter.id !== id || parameter.type.kind !== 'scalar')
          return parameter

        const { defaultValue: _old, ...rest } = parameter
        const next = parameterDefaultFromText(parameter.type.valueType, text)

        return next === undefined ? rest : { ...rest, defaultValue: next }
      }),
    })
  }

  const setParameterFeeds = (
    id: string,
    target: TemplateSettingTarget | null,
  ) => {
    if (!draft) return
    setDraft({ ...draft, placements: withFeeds(draft.placements, id, target) })
  }

  const saveDraft = () => {
    if (!draft) return

    const parsed = notebookTemplateConfigurationSchema.safeParse(draft)

    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      setSaveError(
        `${issue.path.join('.') || t('library.templates.overview.configuration')}: ${issue.message}`,
      )

      return
    }

    setSaveError(null)
    save.mutate(parsed.data)
  }

  const setSignOff = (on: boolean) => {
    if (draft) setDraft({ ...draft, signOffParts: on })
  }

  const edit: TemplateDraft['edit'] = (change) => {
    if (!config) return
    setSaveError(null)
    setDraft((current) => change(current ?? structuredClone(config)))
  }

  return {
    draft,
    saveError,
    saving: save.isPending,
    placements,
    editPlacements,
    parts,
    startEditing,
    stopEditing,
    saveDraft,
    movePlacement,
    setPlacementPart,
    removePlacement: (id) =>
      applyPlacements(editPlacements.filter((row) => row.id !== id)),
    addSection,
    addParameter,
    removeParameter,
    setParameterDefault,
    setParameterFeeds,
    setParts,
    setSignOff,
    edit,
  }
}
