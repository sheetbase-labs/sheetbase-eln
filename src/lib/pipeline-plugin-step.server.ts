import { z } from 'zod'

import { parsePluginName } from './extensions/points'
import {
  ExtensionRunError,
  defaultDeps,
  openCallable,
} from './extensions/runtime.server'
import type { ExtensionRuntimeDeps } from './extensions/runtime.server'
import type {
  invokeWithHostCalls as invokeWithHostCallsDefault,
  personClient as personClientDefault,
} from './extensions/operation-host.server'
import type { PipelinePluginDataStep as PipelineStep } from './pipelines/config'
import { pipelineJsonObjectSchema } from './pipelines/types'
import type { PythonInputRow } from './pipeline-python.server'

type Rows = PythonInputRow[]

type PluginValue = z.core.util.JSONType | Rows

export interface PluginStepScope {
  parameters: Record<string, z.core.util.JSONType>

  previous: Rows | undefined

  inputRows: (name: string) => Promise<Rows | undefined>

  steps: Record<string, Rows>
}

export class PluginStepError extends Error {}

export interface PluginStepRuntime {
  openCallable?: (
    deps: ExtensionRuntimeDeps,
    workspaceId: string,
    extensionKey: string,
    itemId: string,
  ) => Promise<{
    callable: { point: string; tableNames: readonly string[] }
  }>
  invokeWithHostCalls?: typeof invokeWithHostCallsDefault
  personClient?: typeof personClientDefault
}

async function resolveRef(
  ref: string,
  scope: PluginStepScope,
): Promise<PluginValue> {
  const [root, name] = ref.split('.')

  if (root === 'previous') {
    if (!scope.previous)
      throw new PluginStepError(
        'There is no result before this step. Pick an input or an earlier step as its table.',
      )

    return scope.previous
  }

  if (root === 'parameters') {
    if (!name || !Object.hasOwn(scope.parameters, name))
      throw new PluginStepError(`The pipeline setting “${name}” has no value.`)

    return scope.parameters[name]
  }

  if (root === 'inputs') {
    const rows = name ? await scope.inputRows(name) : undefined

    if (!rows)
      throw new PluginStepError(`This pipeline has no input called “${name}”.`)

    return rows
  }

  if (root === 'steps') {
    const rows = name && Object.hasOwn(scope.steps, name) && scope.steps[name]

    if (!rows)
      throw new PluginStepError(
        `Step “${name}” has not run before this step, so there is no table from it.`,
      )

    return rows
  }

  throw new PluginStepError('That table reference is not one a step can read.')
}

export async function runPluginStep(
  args: {
    workspaceId: string
    actorUserId: string
    step: PipelineStep

    deps?: ExtensionRuntimeDeps
    runtime?: PluginStepRuntime
  },
  scope: PluginStepScope,
): Promise<{ rows: Rows }> {
  const plugin = args.step.plugin
  const name = parsePluginName(plugin.operation)

  if (!name) throw new PluginStepError('This step does not name a plugin step.')

  try {
    const deps = args.deps ?? defaultDeps()

    const opened = await (args.runtime?.openCallable ?? openCallable)(
      deps,
      args.workspaceId,
      name.key,
      name.id,
    )

    if (opened.callable.point !== 'pipeline-steps')
      throw new PluginStepError(
        'Only a plugin step that gives back a table can run inside a pipeline.',
      )

    const input: Record<string, PluginValue | undefined> = Object.fromEntries(
      await Promise.all(
        Object.entries(plugin.arguments).map(async ([key, value]) => {
          const object = pipelineJsonObjectSchema.safeParse(value)

          const ref = object.success
            ? z.string().safeParse(object.data.$ref)
            : null

          return [
            key,
            ref?.success ? await resolveRef(ref.data, scope) : value,
          ] as const
        }),
      ),
    )

    for (const table of opened.callable.tableNames)
      if (input[table] === undefined && scope.previous)
        input[table] = scope.previous

    const { invokeWithHostCalls, personClient } = args.runtime
      ? {
          invokeWithHostCalls:
            args.runtime.invokeWithHostCalls ??
            (await import('./extensions/operation-host.server'))
              .invokeWithHostCalls,
          personClient:
            args.runtime.personClient ??
            (await import('./extensions/operation-host.server')).personClient,
        }
      : await import('./extensions/operation-host.server')

    const hosted = await invokeWithHostCalls(
      {
        workspaceId: args.workspaceId,
        actorUserId: args.actorUserId,
        extensionKey: name.key,
        itemId: name.id,
        input,
      },
      {
        workspaceId: args.workspaceId,
        userId: args.actorUserId,
        approve: 'all',
        client: () => personClient(args.workspaceId, args.actorUserId),
      },
      deps,
    )

    if (hosted.kind === 'confirm')
      throw new PluginStepError('The plugin step could not carry on.')

    const output = pipelineJsonObjectSchema.safeParse(hosted.result.output)

    if (!output.success)
      throw new PluginStepError('The plugin step did not give back a table.')

    const table = z.array(pipelineJsonObjectSchema).safeParse(output.data.rows)

    if (!table.success)
      throw new PluginStepError('The plugin step did not give back a table.')

    return { rows: table.data }
  } catch (error) {
    if (error instanceof PluginStepError) throw error
    throw new PluginStepError(
      error instanceof ExtensionRunError || error instanceof Error
        ? error.message
        : String(error),
    )
  }
}
