import type { DataClient } from '#/lib/data-client'
import type { EventCatalogueEntry } from '#/lib/event-catalogue'
import type { LabTable } from '#/lib/lab-api-surface'
import type { OperationDescriptor } from '#/lib/operations/descriptor'

export interface FeatureAgentArea {
  readonly area: string

  readonly match: RegExp

  readonly beforeCore?: boolean
}

export interface Feature {
  readonly name: string

  readonly operations?: readonly OperationDescriptor[]

  readonly events?: readonly EventCatalogueEntry[]

  readonly eventLabels?: Readonly<Record<string, string>>

  readonly labTables?: Readonly<Record<string, LabTable>>

  readonly notExposed?: Readonly<Record<string, string>>
  readonly agentArea?: FeatureAgentArea

  readonly agentMayDelete?: readonly string[]

  readonly assistantReadTools?: readonly string[]

  readonly assistantProposeTools?: readonly string[]

  readonly assistantCardActions?: Readonly<Record<string, string>>

  readonly assistantCovers?: Readonly<Record<string, string>>
}

export const WEBHOOK_SSE_PIPELINE = Object.freeze({
  webhook: true,
  sse: true,
  pipeline: true,
} as const)

export function defineFeature<const TFeature extends Feature>(
  feature: TFeature,
): TFeature {
  return Object.freeze(feature)
}

export interface FeatureActionResult {
  openHref?: string
  note?: string
}

export interface FeatureAssistant<
  TAction extends { kind: string } = { kind: string },
  TTool extends string = string,
> {
  // eslint-disable-next-line @typescript-eslint/method-signature-style
  isAction(action: { kind: string }): action is TAction

  // eslint-disable-next-line @typescript-eslint/method-signature-style
  run(
    client: DataClient,
    action: TAction,
  ): Promise<FeatureActionResult | undefined | void>

  readonly cardWords: Readonly<Record<TAction['kind'], string>>

  readonly __tool?: TTool
}

export function defineAssistant<
  TAction extends { kind: string },
  TTool extends string = string,
>() {
  return (assistant: FeatureAssistant<TAction, TTool>) =>
    Object.freeze(assistant)
}

type ActionOf<T> = T extends FeatureAssistant<infer A, string> ? A : never

type ToolOf<T> =
  T extends FeatureAssistant<{ kind: string }, infer N> ? N : never

export type FeatureActions<TList extends readonly unknown[]> = ActionOf<
  TList[number]
>

export type FeatureProposeTools<TList extends readonly unknown[]> = ToolOf<
  TList[number]
>
