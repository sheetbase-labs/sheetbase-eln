import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { toast } from '#/components/ui/sonner'
import {
  currentVersion,
  draftVersion,
  pipelineDataQueryKeys,
  useDefinitionRuns,
  usePipelineDefinition,
  usePipelineOutputTargets,
  usePipelineVersions,
  usePythonRuntime,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import type { RunDetails } from '#/components/pipelines/run-dialog'
import { notebookDataClient } from '#/lib/notebook-data'
import { stableStringify } from '#/lib/notebook-submission'
import {
  listPipelineRunLogs,
  listPipelineRunPrompts,
  tryPipelineDraft,
} from '#/lib/pipelines/data'
import {
  PIPELINE_CONFIG_VERSION,
  validatePipelineConfig,
} from '#/lib/pipelines/config'
import type {
  ConfigError,
  PipelineConfig,
  PipelineStep,
} from '#/lib/pipelines/config'
import { configFromView, configView } from '#/lib/pipelines/config-view'
import type { PipelineConfigView } from '#/lib/pipelines/config-view'
import { runNumbers, runSteps } from '#/lib/pipelines/run-steps'
import type { RunStepState } from '#/lib/pipelines/run-steps'
import {
  setsByKey,
  usePipelineParameterSets,
} from '#/components/pipelines/parameter-sets/parameter-sets-data'
import { unmetRequirements } from '#/lib/pipelines/python'
import { DEFAULT_START_RULES } from '#/lib/pipelines/start-rules'
import {
  useSetStartRules,
  useStartRules,
} from '#/components/pipelines/starts/starts-data'
import { configForWire, readStoredConfig } from '#/lib/pipelines/step-list'
import { checkVersionFile, versionFileText } from '#/lib/pipelines/version-file'
import type { VersionFileResult } from '#/lib/pipelines/version-file'
import type {
  PipelineDefinitionVersionWire,
  PipelineTrialWire,
  pipelineJsonObjectSchema,
} from '#/lib/pipelines/types'
import type { PipelineDraftProposal } from '#/lib/ai-pipeline-draft'
import { useKeptEdits } from './kept-edits'
import { fetchLatestVersions } from './use-step-previews'

export interface StepFacts {
  rows?: number
  columns?: string[]
}

const stepFactsSchema = z.object({
  name: z.string(),
  rowCount: z.number().optional(),
  columns: z.array(z.string()).optional(),
})

const EMPTY_CONFIG: PipelineConfig = {
  configVersion: PIPELINE_CONFIG_VERSION,
  mode: 'standard',
  parameters: [],
  inputs: [],
  steps: [],
  output: { mode: 'none', datasetLabel: '' },
}

function fileVersionNote(
  source: { lifecycle: string; version: number } | undefined,
  current: { version: number } | undefined,
): string | undefined {
  if (!source) return undefined

  return source.lifecycle === 'draft' && current
    ? t('features.pipelineVersionFile.editor.draftNote', {
        version: current.version,
      })
    : undefined
}

function withoutPin(config: PipelineConfig): PipelineConfig {
  const { pythonRuntime: _pin, ...rest } = config

  return rest
}

/** The newest version of the dataset each input usually reads, by input. */
async function usualVersions(
  config: PipelineConfig,
): Promise<Record<string, string>> {
  const latest = await fetchLatestVersions(
    config.inputs.flatMap((input) =>
      input.datasetId ? [input.datasetId] : [],
    ),
  )

  return Object.fromEntries(
    config.inputs.flatMap((input) => {
      const version = input.datasetId ? latest[input.datasetId] : undefined

      return version ? [[input.name, version]] : []
    }),
  )
}

function usePipelineTrial({
  built,
  workspaceId,
  configKey,
  invalidate,
}: {
  built: PipelineConfig | null
  workspaceId: string
  configKey: string
  invalidate: () => void
}) {
  const [trialDialog, setTrialDialog] = useState(false)
  const [trialDetails, setTrialDetails] = useState<RunDetails | null>(null)
  const [trialAt, setTrialAt] = useState<Date | null>(null)

  const [trialResult, setTrialResult] = useState<{
    report: PipelineTrialWire
    ranWith: string
  } | null>(null)

  const tryDraft = useMutation({
    mutationFn: async (details: RunDetails) => {
      if (!built) throw new Error(t('data.pipelineSteps.couldnTTryDraft'))

      return tryPipelineDraft({
        workspaceId,
        configuration: built,
        inputVersions: {
          ...(await usualVersions(built)),
          ...details.inputVersions,
        },
        parameters: details.parameters,
      })
    },
    onSuccess: (report, details) => {
      setTrialDialog(false)
      setTrialDetails(details)
      setTrialResult({ report, ranWith: configKey })
      setTrialAt(new Date())
      invalidate()
    },
    onError: (error) => {
      setTrialDialog(false)
      toast.error(
        error instanceof Error
          ? error.message
          : t('data.pipelineSteps.couldnTTryDraft'),
      )
    },
  })

  const startTrial = () => {
    if (!built) return
    const { inputs, parameters } = built

    // Nothing to ask when every input has its usual dataset.
    if (inputs.every((input) => input.datasetId) && !parameters.length) {
      tryDraft.mutate({ inputVersions: {}, parameters: {} })

      return
    }

    setTrialDialog(true)
  }

  const submitTrial = (details: RunDetails) => {
    setTrialDetails(details)
    tryDraft.mutate(details)
  }

  return {
    trialDialog,
    setTrialDialog,
    trialDetails,
    trialAt,
    trialResult,
    tryDraft,
    startTrial,
    submitTrial,
  }
}

export type Selection = 'inputs' | 'output' | 'settings' | `step:${string}`

export interface SimpleDraft {
  dirty: boolean

  complete: boolean

  save: () => Promise<string | undefined>
}

function usePipelineConfigState({
  pipelineId,
  stored,
  advanced,
  sourceKey,
  definition,
  startRules,
  source,
  current,
  runtime,
  parameterSets,
}: {
  pipelineId: string
  stored: PipelineConfig | null
  advanced: boolean
  sourceKey: string
  definition: ReturnType<typeof usePipelineDefinition>
  startRules: ReturnType<typeof useStartRules>
  source: PipelineDefinitionVersionWire | undefined
  current: PipelineDefinitionVersionWire | undefined
  runtime: ReturnType<typeof usePythonRuntime>
  parameterSets: ReturnType<typeof usePipelineParameterSets>
}) {
  const kept = useKeptEdits(pipelineId, sourceKey)
  const targets = usePipelineOutputTargets()

  const datasets = useMemo(
    () =>
      Object.fromEntries(
        (targets.data?.datasets ?? []).flatMap((d) =>
          d.displayId ? [[d.displayId, d.id]] : [],
        ),
      ),
    [targets.data],
  )

  const pipelineNames = useMemo(
    () =>
      [definition.data?.display_id ?? '', definition.data?.key ?? ''].filter(
        Boolean,
      ),
    [definition.data],
  )

  const savedFile = useMemo(
    () =>
      stored && advanced
        ? versionFileText(stored, {
            title: definition.data?.name,
            pipeline: pipelineNames[0] ?? '',
            version: source?.version,
            startRules: startRules.data,
            datasets,
            versionNote: fileVersionNote(
              source,
              current?.lifecycle === 'published' ? current : undefined,
            ),
          })
        : '',

    [
      stored,
      advanced,
      definition.data,
      pipelineNames,
      source,
      current,
      startRules.data,
      datasets,
    ],
  )

  const [fileState, setFileState] = useState<{
    key: string
    text: string
  } | null>(null)

  const fileText = fileState?.key === sourceKey ? fileState.text : savedFile

  const setFileText = (text: string) => setFileState({ key: sourceKey, text })

  const pin = runtime.data?.available
    ? runtime.data.runtime
    : stored?.pythonRuntime

  const fileCheck = useMemo<VersionFileResult | null>(
    () =>
      advanced
        ? checkVersionFile(fileText, {
            pipeline: pipelineNames,
            pythonRuntime: pin,
            datasets,
            sets: parameterSets.data ? setsByKey(parameterSets.data) : {},
          })
        : null,

    [
      advanced,
      fileText,
      definition.data,
      pipelineNames,
      pin,
      datasets,
      parameterSets.data,
    ],
  )

  const fileConfig = fileCheck?.config ?? stored

  const rulesToSave =
    fileCheck?.startRules &&
    JSON.stringify(fileCheck.startRules) !==
      JSON.stringify(startRules.data ?? DEFAULT_START_RULES)
      ? fileCheck.startRules
      : null

  const config = advanced ? fileConfig : (kept.edited ?? stored)

  const shown = stored !== null

  const setConfig = (update: (config: PipelineConfig) => PipelineConfig) => {
    if (!config || advanced) return
    kept.keep(update(config))
  }

  const dirty = useMemo(
    () =>
      Boolean(
        rulesToSave ||
        (config &&
          stored &&
          JSON.stringify(configForWire(withoutPin(config))) !==
            JSON.stringify(configForWire(withoutPin(stored)))),
      ),
    [config, stored, rulesToSave],
  )

  return {
    pipelineNames,
    savedFile,
    fileText,
    setFileText,
    fileCheck,
    rulesToSave,
    config,
    shown,
    setConfig,
    discard: kept.discard,
    dirty,
  }
}

function usePipelineBuildState({
  config,
  fileCheck,
  runtime,
}: {
  config: PipelineConfig | null
  fileCheck: VersionFileResult | null
  runtime: ReturnType<typeof usePythonRuntime>
}) {
  const usesPython = Boolean(config?.steps.some((s) => s.kind === 'python'))

  const pythonRuntime = usesPython
    ? runtime.data?.available
      ? runtime.data.runtime
      : config?.pythonRuntime
    : undefined

  const pythonUnavailable =
    usesPython && !pythonRuntime && !runtime.isLoading
      ? (runtime.data?.message ?? t('data.pipelineSteps.pythonAvailableYetAsk'))
      : null

  const built = useMemo<PipelineConfig | null>(() => {
    if (!config) return null
    const { pythonRuntime: _old, pythonRequirements, ...rest } = config
    const next: PipelineConfig = { ...rest }

    if (pythonRuntime) next.pythonRuntime = pythonRuntime

    if (usesPython && pythonRequirements?.length)
      next.pythonRequirements = pythonRequirements

    return next
  }, [config, pythonRuntime, usesPython])

  const errors = useMemo<ConfigError[]>(() => {
    if (!built) return []

    return [
      ...(fileCheck
        ? fileCheck.problems.map((problem) => ({
            code: 'invalid_value' as const,
            field: `line ${problem.line}`,
            message: t('features.pipelineVersionFile.editor.problemAt', {
              line: problem.line,
              message: problem.message,
            }),
          }))
        : validatePipelineConfig(built)),
      ...(usesPython && runtime.data?.packages
        ? unmetRequirements(
            built.pythonRequirements ?? [],
            runtime.data.packages,
          ).map((message) => ({
            code: 'invalid_value' as const,
            field: 'pythonRequirements',
            message,
          }))
        : []),
    ]
  }, [built, fileCheck, usesPython, runtime.data?.packages])

  const problemsOf = (index: number) =>
    errors.filter(
      (e) =>
        e.field === `steps[${index}]` || e.field.startsWith(`steps[${index}].`),
    )

  const canSave = Boolean(built) && errors.length === 0 && !pythonUnavailable

  return {
    built,
    usesPython,
    pythonRuntime,
    pythonUnavailable,
    errors,
    problemsOf,
    canSave,
  }
}

function usePipelineRunState({
  runs,
  list,
  trialResult,
}: {
  runs: ReturnType<typeof useDefinitionRuns>
  list: PipelineDefinitionVersionWire[]
  trialResult: { report: PipelineTrialWire; ranWith: string } | null
}) {
  const latestRun = runs.data?.at(0)
  const latestRunId = latestRun?.id

  const latestLogs = useQuery({
    queryKey: pipelineDataQueryKeys.runLogs(latestRunId ?? ''),
    queryFn: () => listPipelineRunLogs(notebookDataClient, latestRunId ?? ''),
    enabled: Boolean(latestRunId),
  })

  const facts = useMemo(() => {
    const byName: Partial<Record<string, StepFacts>> = {}

    const read = (
      detail: z.output<typeof pipelineJsonObjectSchema>,
      into: Partial<Record<string, StepFacts>>,
    ) => {
      const fact = stepFactsSchema.safeParse(detail)

      if (!fact.success) return
      into[fact.data.name] = {
        rows: fact.data.rowCount,
        columns: fact.data.columns,
      }
    }

    if (latestRun && latestLogs.data) {
      for (const entry of latestLogs.data)
        if (entry.stage === 'step') read(entry.detail, byName)
    }

    const trialFacts: Partial<Record<string, StepFacts>> = {}

    if (trialResult?.report.ok)
      for (const entry of trialResult.report.logs)
        if (entry.stage === 'step' && entry.detail)
          read(entry.detail, trialFacts)

    return { run: byName, trial: trialFacts }
  }, [latestRun, latestLogs.data, trialResult])

  const latestPrompts = useQuery({
    queryKey: pipelineDataQueryKeys.runPrompts(latestRunId ?? ''),
    queryFn: () =>
      listPipelineRunPrompts(notebookDataClient, latestRunId ?? ''),
    enabled: latestRun?.status === 'waiting',
  })

  const latestRunVersion = list.find(
    (v) => v.id === latestRun?.definition_version_id,
  )

  const runStates = useMemo(() => {
    const states: Partial<Record<string, RunStepState>> = {}

    const runConfig = latestRunVersion
      ? readStoredConfig(latestRunVersion.configuration)
      : null

    if (!latestRun || !runConfig) return states

    for (const step of runSteps(
      runConfig,
      latestRun,
      latestLogs.data ?? [],
      latestPrompts.data?.at(0),
    ))
      states[step.name] = step.state

    return states
  }, [latestRun, latestRunVersion, latestLogs.data, latestPrompts.data])

  const latestRunNumber = latestRun
    ? runNumbers(runs.data ?? []).get(latestRun.id)
    : undefined

  return { latestRun, facts, runStates, latestRunNumber }
}

export function usePipelineEditorModel(
  pipelineId: string,
  workspaceId: string,
  userId: string,
) {
  const queryClient = useQueryClient()
  const versions = usePipelineVersions(pipelineId)
  const list = versions.data ?? []
  const definition = usePipelineDefinition(pipelineId)
  const startRules = useStartRules(pipelineId)
  const setStartRules = useSetStartRules(workspaceId, pipelineId)
  const draft = draftVersion(list)
  const current = currentVersion(list)
  const source = draft ?? current
  const runs = useDefinitionRuns(list)
  const members = useWorkspaceMemberNames()
  const runtime = usePythonRuntime()

  const stored = useMemo(
    () => (source ? readStoredConfig(source.configuration) : EMPTY_CONFIG),
    [source],
  )

  const sourceKey = `${source?.id ?? 'none'}:${source?.revision ?? 0}`
  const advanced = stored?.mode === 'advanced'
  const parameterSets = usePipelineParameterSets()

  const {
    savedFile,
    fileText,
    setFileText,
    fileCheck,
    rulesToSave,
    config,
    shown,
    setConfig,
    discard,
    dirty,
  } = usePipelineConfigState({
    pipelineId,
    stored,
    advanced,
    sourceKey,
    definition,
    startRules,
    source,
    current,
    runtime,
    parameterSets,
  })

  const [selected, setSelected] = useState<Selection | null>(null)

  const { built, usesPython, pythonUnavailable, errors, problemsOf, canSave } =
    usePipelineBuildState({ config, fileCheck, runtime })

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['ui-port', 'pipelines'] })

  const writeDraft = async (next: PipelineConfig) => {
    const saved = draft
      ? await notebookDataClient.rpc(
          'update_pipeline_definition_version_draft',
          {
            p_workspace_id: workspaceId,
            p_version_id: draft.id,
            p_expected_revision: draft.revision,
            p_configuration: configForWire(next),
          },
        )
      : await notebookDataClient.rpc('create_pipeline_definition_version', {
          p_workspace_id: workspaceId,
          p_definition_id: pipelineId,
          p_configuration: configForWire(next),
        })

    if (rulesToSave) await setStartRules.mutateAsync(rulesToSave)

    return saved
  }

  const saveDraft = useMutation({
    mutationFn: async () => {
      if (!built) throw new Error(t('data.pipelineSteps.couldnTSave'))
      await writeDraft(built)
    },
    onSuccess: () => {
      discard()
      toast(
        draft
          ? t('data.pipelineSteps.draftUpdated')
          : t('data.pipelineSteps.draftVersionCreated'),
      )
      void invalidate()
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('data.pipelineSteps.couldnTSave'),
      ),
  })

  const [simple, setSimple] = useState<SimpleDraft | null>(null)

  const convertToAdvanced = useMutation({
    mutationFn: async () => {
      if (!built || advanced)
        throw new Error(t('data.pipelineSteps.couldnTSave'))
      await writeDraft({ ...built, mode: 'advanced' })
    },
    onSuccess: () => {
      toast(t('features.pipelineVersionFile.convert.done'))
      void invalidate()
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('data.pipelineSteps.couldnTSave'),
      ),
  })

  const fileJump = useRef<((line: number, column?: number) => void) | null>(
    null,
  )

  const ensureDraft = async () => {
    if (simple) {
      if (!simple.complete)
        throw new Error(t('data.pipelineSteps.draftPublish'))

      const savedId = simple.dirty || !draft ? await simple.save() : draft.id

      if (!savedId) throw new Error(t('data.pipelineSteps.draftPublish'))

      return savedId
    }

    if (!built) throw new Error(t('data.pipelineSteps.draftPublish'))
    let versionId = draft?.id

    if (dirty || !draft) {
      const saved = await writeDraft(built)

      // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
      versionId = (saved as { id?: string } | null)?.id ?? versionId
    }

    if (!versionId) throw new Error(t('data.pipelineSteps.draftPublish'))

    return versionId
  }

  // Postgres hands a saved draft's keys back in another order.
  const configKey = built ? stableStringify(configForWire(built)) : ''

  const trial = usePipelineTrial({
    built,
    workspaceId,
    configKey,
    invalidate,
  })

  const draftAsVersion: PipelineDefinitionVersionWire = {
    definition_id: pipelineId,
    workspace_id: workspaceId,
    lifecycle: 'draft',
    configuration_format_version: PIPELINE_CONFIG_VERSION,
    revision: draft?.revision ?? 0,
    created_at: draft?.created_at ?? '',
    updated_at: draft?.updated_at ?? '',
    created_by_user_id: draft?.created_by_user_id ?? null,
    published_at: null,
    published_by_user_id: null,
    retired_at: null,
    retired_by_user_id: null,
    id: draft?.id ?? 'draft',
    version: draft?.version ?? 0,
    configuration: built ? configForWire(built) : {},
  }

  const { latestRun, facts, runStates, latestRunNumber } = usePipelineRunState({
    runs,
    list,
    trialResult: trial.trialResult,
  })

  const applyAiDraft = async (proposal: PipelineDraftProposal) => {
    if (!config) return
    const d = proposal.config

    const view: PipelineConfigView = {
      configVersion: PIPELINE_CONFIG_VERSION,
      mode: config.mode,
      description: d.description ?? config.description ?? undefined,
      parameters: d.parameters,
      inputs: d.inputs,
      transform: { language: 'sql', statement: d.transform.statement },
      output: {
        ...config.output,
        mode: d.output.mode,
        datasetName: d.output.datasetName ?? '',
        schemaVersionId: d.output.schemaVersionId,
        datasetId: d.output.datasetId,
        datasetLabel: d.output.datasetLabel ?? '',
        fieldMapping: undefined,
      },
    }

    if (d.steps.length) view.steps = d.steps

    const drafted = configFromView(view)
    const taken = new Set(drafted.steps.map((s) => s.name))

    const effects: PipelineStep[] = config.steps.filter(
      (s) => (s.kind === 'action' || s.kind === 'notify') && !taken.has(s.name),
    )

    const next: PipelineConfig = {
      ...drafted,
      steps: [...drafted.steps, ...effects],
    }

    const problem = validatePipelineConfig(next).at(0)

    if (problem) throw new Error(problem.message)
    await writeDraft(next)
    await invalidate()
  }

  const aiContext = config ? configView(config) : null

  return {
    pipelineId,
    workspaceId,
    userId,
    versions,
    definition,
    list,
    draft,
    current,
    source,
    runs,
    latestRun,
    members: members.data ?? {},
    runtime,
    config,
    built,
    advanced,
    fileText,
    setFileText,
    savedFile,
    fileCheck,
    fileJump,
    convertToAdvanced,
    shown,
    setConfig,
    discard,
    dirty,
    selected,
    setSelected,
    errors,
    problemsOf,
    canSave,
    usesPython,
    pythonUnavailable,
    saveDraft,
    ensureDraft,
    simple,
    setSimple,
    tryDraft: trial.tryDraft,
    startTrial: trial.startTrial,
    submitTrial: trial.submitTrial,
    trialDialog: trial.trialDialog,
    setTrialDialog: trial.setTrialDialog,
    trialDetails: trial.trialDetails,
    trialResult: trial.trialResult,
    trialAt: trial.trialAt,
    configKey,
    draftAsVersion,
    facts,
    runStates,
    latestRunNumber,
    applyAiDraft,
    aiContext,
  }
}

export type PipelineEditor = ReturnType<typeof usePipelineEditorModel>

const EditorContext = createContext<PipelineEditor | null>(null)

export const PipelineEditorProvider = EditorContext.Provider

export function usePipelineEditor(): PipelineEditor {
  const editor = useContext(EditorContext)

  if (!editor) throw new Error('The pipeline editor is not mounted.')

  return editor
}
