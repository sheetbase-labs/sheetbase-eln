import type { ReactNode } from 'react'
import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { Spinner } from '#/components/ui/spinner'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { LinkedText } from '#/components/ui/linked-text'
import {
  callLine,
  foundLine,
  groupSteps,
  itemLine,
  stepWords,
} from '#/lib/assistant-steps'
import type { StepCall, StepItem, StepState } from '#/lib/assistant-steps'

type StepText = (props: { text: string }) => ReactNode

const callKey = (call: StepCall) => `${call.toolName}:${callLine(call)}`

function uniqueKeys(values: readonly string[]): string[] {
  const seen = new Map<string, number>()

  return values.map((value) => {
    const count = seen.get(value) ?? 0
    seen.set(value, count + 1)

    return count === 0 ? value : `${value}#${count}`
  })
}

function StateIcon({ state }: { state: StepState }) {
  return state === 'running' ? (
    <Spinner size={12} />
  ) : state === 'failed' ? (
    <Icon name="warn" size={12} />
  ) : (
    <Icon name="check" size={12} />
  )
}

function Found({ call, Text }: { call: StepCall; Text: StepText }) {
  const line =
    call.state === 'done' && stepWords(call).lists
      ? foundLine(call.refs ?? [])
      : null

  return line ? (
    <span className="text-fg-muted">
      {' · '}
      <Text text={line} />
    </span>
  ) : null
}

function StepRow({ call, Text }: { call: StepCall; Text: StepText }) {
  return (
    <div
      className="flex items-start gap-1.5 text-label text-fg-muted"
      data-testid="assistant-lookup"
      data-state={call.state}
    >
      <span className="mt-[3px] shrink-0">
        <StateIcon state={call.state} />
      </span>
      <span className="min-w-0 break-words">
        <Text text={callLine(call)} />
        <Found call={call} Text={Text} />
      </span>
    </div>
  )
}

function StepGroup({ item, Text }: { item: StepItem; Text: StepText }) {
  const keys = uniqueKeys(item.calls.map(callKey))

  return (
    <Collapsible>
      <div
        className="flex items-start gap-1.5 text-label text-fg-muted"
        data-testid="assistant-lookup"
        data-state="done"
        data-merged={item.calls.length}
      >
        <span className="mt-[3px] shrink-0">
          <StateIcon state="done" />
        </span>
        <span className="min-w-0 break-words">
          <Text text={itemLine(item)} />
        </span>
        <CollapsibleTrigger className="mt-px shrink-0 text-fg-muted">
          <span className="sr-only">
            {t('notebook.assistantPanel.step.showEach')}
          </span>
        </CollapsibleTrigger>
      </div>
      <CollapsiblePanel>
        <div
          className="mt-1 ml-[18px] flex flex-col gap-1 border-l border-border-subtle pl-2.5"
          data-testid="assistant-lookup-each"
        >
          {item.calls.map((call, index) => (
            <StepRow key={keys[index]} call={call} Text={Text} />
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function StepList({
  calls,
  Text = LinkedText,
}: {
  calls: readonly StepCall[]

  Text?: StepText
}) {
  const items = groupSteps(calls)
  const keys = uniqueKeys(items.map((item) => callKey(item.calls[0])))

  return (
    <div className="flex flex-col gap-1">
      {items.map((item, index) =>
        item.calls.length > 1 ? (
          <StepGroup key={keys[index]} item={item} Text={Text} />
        ) : (
          <StepRow key={keys[index]} call={item.calls[0]} Text={Text} />
        ),
      )}
    </div>
  )
}
