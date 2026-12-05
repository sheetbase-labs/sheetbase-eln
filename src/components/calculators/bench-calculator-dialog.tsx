import { t } from '#/copy'
import { useMemo, useState } from 'react'

import { Button } from '#/components/ui/button'
import { CopyButton } from '#/components/ui/copy-button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Tabs } from '#/components/ui/tabs'
import {
  convertTemperature,
  convertWithWeight,
  dilutionRecipe,
  solveDilution,
  solveMolarity,
} from '#/lib/calculators/calculators'
import type {
  CalcResult,
  DilutionTarget,
  MolarityTarget,
  Quantity,
  TempUnit,
} from '#/lib/calculators/calculators'
import { formatQuantity, unitById, unitsOfKind } from '#/lib/calculators/units'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import { PluginCalculatorPanel } from './plugin-calculator-panel'
import type { UnitKind } from '#/lib/calculators/units'

export interface CalculatorInsert {
  label: string
  value: number
  unit: string
  provenance: string
}

const TABS = ['molarity', 'dilution', 'convert', 'plugins'] as const

type Tab = (typeof TABS)[number]

const CONVERT_KINDS = [
  'mass',
  'volume',
  'concentration',
  'amount',
  'massMoles',
  'temperature',
] as const

const TEMPERATURE_UNITS: readonly TempUnit[] = ['C', 'F', 'K']

interface Answer {
  value: number
  unitLabel: string
  label: string
  workings: string
  note?: string
}

const toNumber = (raw: string) => (raw.trim() === '' ? NaN : Number(raw))

function QuantityInput({
  label,
  value,
  unit,
  kind,
  onChange,
}: {
  label: string
  value: string
  unit: string
  kind: UnitKind
  onChange: (value: string, unit: string) => void
}) {
  return (
    <div className="flex flex-col gap-1 text-label">
      <span className="font-medium text-fg">{label}</span>
      <div className="flex gap-2">
        <Input
          inputMode="decimal"
          value={value}
          aria-label={label}
          onChange={(e) => onChange(e.target.value, unit)}
        />
        <Select
          className="w-24 shrink-0"
          value={unit}
          aria-label={t('calculators.fields.unit')}
          onChange={(e) => onChange(value, e.target.value)}
        >
          {unitsOfKind(kind).map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}

function SolveFor<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-col gap-1 text-label">
      <span className="font-medium text-fg">
        {t('calculators.fields.solveFor')}
      </span>
      <Select
        value={value}
        aria-label={t('calculators.fields.solveFor')}
        onChange={(e) =>
          onChange(options.find((o) => o.id === e.target.value)?.id ?? value)
        }
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  )
}

function q(value: string, unit: string): Quantity {
  return { value: toNumber(value), unit }
}

const fromResult = (r: CalcResult) => (r.ok ? r : null)

interface QuantityState {
  v: string
  u: string
}

interface MolarityState {
  target: MolarityTarget
  mw: string
  mass: QuantityState
  volume: QuantityState
  conc: QuantityState
}

interface DilutionState {
  target: DilutionTarget
  c1: QuantityState
  v1: QuantityState
  c2: QuantityState
  v2: QuantityState
}

interface ConvertState {
  kind: ConvertKind
  value: string
  from: string
  to: string
  mw: string
}

function molarityAnswer(state: MolarityState): Answer | null {
  const result = solveMolarity({
    target: state.target,
    molecularWeight: toNumber(state.mw),
    mass: q(state.mass.v, state.mass.u),
    volume: q(state.volume.v, state.volume.u),
    concentration: q(state.conc.v, state.conc.u),
  })

  const r = fromResult(result)

  if (!r) return null

  const part = (x: QuantityState) => `${x.v} ${unitById(x.u).label}`

  const workings =
    state.target === 'mass'
      ? t('calculators.workings.molarity', {
          concentration: part(state.conc),
          volume: part(state.volume),
          weight: state.mw,
        })
      : `${state.mw} g/mol, ${state.target === 'volume' ? part(state.mass) + ', ' + part(state.conc) : part(state.mass) + ', ' + part(state.volume)}`

  return {
    value: r.value,
    unitLabel: unitById(r.unit).label,
    label: t(`calculators.molarity.${state.target}`),
    workings,
  }
}

function dilutionAnswer(state: DilutionState): Answer | null {
  const result = solveDilution({
    target: state.target,
    c1: q(state.c1.v, state.c1.u),
    v1: q(state.v1.v, state.v1.u),
    c2: q(state.c2.v, state.c2.u),
    v2: q(state.v2.v, state.v2.u),
  })

  const recipe =
    state.target === 'v1'
      ? dilutionRecipe({
          stock: q(state.c1.v, state.c1.u),
          target: q(state.c2.v, state.c2.u),
          finalVolume: q(state.v2.v, state.v2.u),
        })
      : null

  const r = fromResult(result)

  if (!r) return null

  const part = (x: QuantityState) => `${x.v} ${unitById(x.u).label}`

  const parts = {
    c1: state.target === 'c1' ? '?' : part(state.c1),
    v1: state.target === 'v1' ? '?' : part(state.v1),
    c2: state.target === 'c2' ? '?' : part(state.c2),
    v2: state.target === 'v2' ? '?' : part(state.v2),
  }

  const recipeText =
    recipe && recipe.feasible
      ? t('calculators.dilution.recipe', {
          stock: `${formatQuantity(recipe.stock.value)} ${unitById(recipe.stock.unit).label}`,
          diluent: `${formatQuantity(recipe.diluent.value)} ${unitById(recipe.diluent.unit).label}`,
        })
      : undefined

  return {
    value: r.value,
    unitLabel: unitById(r.unit).label,
    label: t(`calculators.dilution.${state.target}`),
    workings: t('calculators.workings.dilution', parts),
    note: recipeText,
  }
}

function convertOptions(kind: ConvertKind): { id: string; label: string }[] {
  return kind === 'temperature'
    ? [
        { id: 'C', label: '°C' },
        { id: 'F', label: '°F' },
        { id: 'K', label: 'K' },
      ]
    : (kind === 'massMoles'
        ? [...unitsOfKind('mass'), ...unitsOfKind('amount')]
        : unitsOfKind(kind)
      ).map((u) => ({ id: u.id, label: u.label }))
}

function convertAnswer(state: ConvertState): Answer | null {
  const options = convertOptions(state.kind)
  const n = toNumber(state.value)

  const result: CalcResult = !Number.isFinite(n)
    ? { ok: false, reason: 'missing' }
    : state.kind === 'temperature'
      ? {
          ok: true,
          value: convertTemperature(
            n,
            TEMPERATURE_UNITS.find((unit) => unit === state.from) ?? 'C',
            TEMPERATURE_UNITS.find((unit) => unit === state.to) ?? 'C',
          ),
          unit: state.to,
          summary: 'temperature',
        }
      : convertWithWeight({
          value: n,
          from: state.from,
          to: state.to,
          molecularWeight: toNumber(state.mw),
        })

  const r = fromResult(result)

  if (!r) return null

  const labelOf = (id: string) => options.find((o) => o.id === id)?.label ?? id

  return {
    value: r.value,
    unitLabel: labelOf(state.to),
    label: t('calculators.insertedLabel.convert'),
    workings: t('calculators.workings.convert', {
      value: `${state.value} ${labelOf(state.from)}`,
      unit: labelOf(state.to),
    }),
  }
}

function MolarityPanel({
  state,
  onChange,
}: {
  state: MolarityState
  onChange: (patch: Partial<MolarityState>) => void
}) {
  const { target, mw, mass, volume, conc } = state

  const result = useMemo(
    () =>
      solveMolarity({
        target,
        molecularWeight: toNumber(mw),
        mass: q(mass.v, mass.u),
        volume: q(volume.v, volume.u),
        concentration: q(conc.v, conc.u),
      }),
    [target, mw, mass, volume, conc],
  )

  return (
    <div className="grid gap-3">
      <SolveFor
        value={target}
        onChange={(next) => onChange({ target: next })}
        options={[
          { id: 'mass', label: t('calculators.fields.mass') },
          { id: 'volume', label: t('calculators.fields.volume') },
          { id: 'concentration', label: t('calculators.fields.concentration') },
        ]}
      />
      <label className="flex flex-col gap-1 text-label">
        <span className="font-medium text-fg">
          {t('calculators.fields.molecularWeight')}
        </span>
        <Input
          inputMode="decimal"
          value={mw}
          onChange={(e) => onChange({ mw: e.target.value })}
        />
      </label>
      {target !== 'mass' ? (
        <QuantityInput
          label={t('calculators.fields.mass')}
          kind="mass"
          value={mass.v}
          unit={mass.u}
          onChange={(v, u) => onChange({ mass: { v, u } })}
        />
      ) : null}
      {target !== 'volume' ? (
        <QuantityInput
          label={t('calculators.fields.volume')}
          kind="volume"
          value={volume.v}
          unit={volume.u}
          onChange={(v, u) => onChange({ volume: { v, u } })}
        />
      ) : null}
      {target !== 'concentration' ? (
        <QuantityInput
          label={t('calculators.fields.concentration')}
          kind="concentration"
          value={conc.v}
          unit={conc.u}
          onChange={(v, u) => onChange({ conc: { v, u } })}
        />
      ) : null}
      <p className="text-label text-fg-muted">
        {t('calculators.molarity.hint')}
      </p>
      <Status result={result} />
    </div>
  )
}

function Status({ result }: { result: CalcResult }) {
  if (result.ok) return null

  return (
    <p className="text-label text-fg-muted" role="status">
      {result.reason === 'invalid'
        ? t('calculators.invalid')
        : t('calculators.needMore')}
    </p>
  )
}

function DilutionPanel({
  state,
  onChange,
}: {
  state: DilutionState
  onChange: (patch: Partial<DilutionState>) => void
}) {
  const { target, c1, v1, c2, v2 } = state

  const result = useMemo(
    () =>
      solveDilution({
        target,
        c1: q(c1.v, c1.u),
        v1: q(v1.v, v1.u),
        c2: q(c2.v, c2.u),
        v2: q(v2.v, v2.u),
      }),
    [target, c1, v1, c2, v2],
  )

  const recipe = useMemo(() => {
    if (target !== 'v1') return null

    return dilutionRecipe({
      stock: q(c1.v, c1.u),
      target: q(c2.v, c2.u),
      finalVolume: q(v2.v, v2.u),
    })
  }, [target, c1, c2, v2])

  const field = (
    id: DilutionTarget,
    label: string,
    kind: UnitKind,
    quantity: { v: string; u: string },
    set: (s: { v: string; u: string }) => void,
  ) =>
    target === id ? null : (
      <QuantityInput
        label={label}
        kind={kind}
        value={quantity.v}
        unit={quantity.u}
        onChange={(v, u) => set({ v, u })}
      />
    )

  return (
    <div className="grid gap-3">
      <SolveFor
        value={target}
        onChange={(next) => onChange({ target: next })}
        options={[
          { id: 'v1', label: t('calculators.dilution.v1') },
          { id: 'c1', label: t('calculators.dilution.c1') },
          { id: 'c2', label: t('calculators.dilution.c2') },
          { id: 'v2', label: t('calculators.dilution.v2') },
        ]}
      />
      {field(
        'c1',
        t('calculators.fields.stockConcentration'),
        'concentration',
        c1,
        (next) => onChange({ c1: next }),
      )}
      {field(
        'c2',
        t('calculators.fields.finalConcentration'),
        'concentration',
        c2,
        (next) => onChange({ c2: next }),
      )}
      {field('v2', t('calculators.fields.finalVolume'), 'volume', v2, (next) =>
        onChange({ v2: next }),
      )}
      {field('v1', t('calculators.fields.stockVolume'), 'volume', v1, (next) =>
        onChange({ v1: next }),
      )}
      <p className="text-label text-fg-muted">
        {t('calculators.dilution.hint')}
      </p>
      {recipe && !recipe.feasible ? (
        <p className="text-label text-danger" role="status">
          {t('calculators.dilution.weakStock')}
        </p>
      ) : null}
      <Status result={result} />
    </div>
  )
}

type ConvertKind = UnitKind | 'massMoles' | 'temperature'

const CONVERT_DEFAULTS: Record<ConvertKind, [string, string]> = {
  mass: ['mg', 'ug'],
  volume: ['mL', 'uL'],
  concentration: ['mM', 'uM'],
  amount: ['mmol', 'umol'],
  massMoles: ['mg', 'umol'],
  temperature: ['C', 'F'],
}

function ConvertPanel({
  state,
  onChange,
}: {
  state: ConvertState
  onChange: (patch: Partial<ConvertState>) => void
}) {
  const { kind, value, from, to, mw } = state

  function changeKind(next: ConvertKind) {
    onChange({
      kind: next,
      from: CONVERT_DEFAULTS[next][0],
      to: CONVERT_DEFAULTS[next][1],
    })
  }

  const options = useMemo(() => convertOptions(kind), [kind])

  const result: CalcResult = useMemo(() => {
    const n = toNumber(value)

    if (!Number.isFinite(n)) return { ok: false, reason: 'missing' }

    if (kind === 'temperature') {
      return {
        ok: true,
        value: convertTemperature(
          n,
          TEMPERATURE_UNITS.find((unit) => unit === from) ?? 'C',
          TEMPERATURE_UNITS.find((unit) => unit === to) ?? 'C',
        ),
        unit: to,
        summary: 'temperature',
      }
    }

    return convertWithWeight({
      value: n,
      from,
      to,
      molecularWeight: toNumber(mw),
    })
  }, [kind, value, from, to, mw])

  const needsWeight =
    kind === 'massMoles' &&
    unitById(from).kind !== unitById(to).kind &&
    !(toNumber(mw) > 0)

  return (
    <div className="grid gap-3">
      <label className="flex flex-col gap-1 text-label">
        <span className="font-medium text-fg">
          {t('calculators.fields.quantity')}
        </span>
        <Select
          value={kind}
          aria-label={t('calculators.fields.quantity')}
          onChange={(e) =>
            changeKind(
              CONVERT_KINDS.find((candidate) => candidate === e.target.value) ??
                kind,
            )
          }
        >
          {(
            [
              'mass',
              'volume',
              'concentration',
              'amount',
              'massMoles',
              'temperature',
            ] as const
          ).map((k) => (
            <option key={k} value={k}>
              {t(`calculators.convert.${k}`)}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-label">
        <span className="font-medium text-fg">
          {t('calculators.fields.value')}
        </span>
        <Input
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ['from', from],
            ['to', to],
          ] as const
        ).map(([id, current]) => (
          <label key={id} className="flex flex-col gap-1 text-label">
            <span className="font-medium text-fg">
              {t(`calculators.fields.${id}`)}
            </span>
            <Select
              value={current}
              aria-label={t(`calculators.fields.${id}`)}
              onChange={(e) =>
                onChange(
                  id === 'from'
                    ? { from: e.target.value }
                    : { to: e.target.value },
                )
              }
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      {kind === 'massMoles' ? (
        <label className="flex flex-col gap-1 text-label">
          <span className="font-medium text-fg">
            {t('calculators.fields.molecularWeight')}
          </span>
          <Input
            inputMode="decimal"
            value={mw}
            onChange={(e) => onChange({ mw: e.target.value })}
          />
        </label>
      ) : null}
      {needsWeight ? (
        <p className="text-label text-fg-muted" role="status">
          {t('calculators.convert.needsWeight')}
        </p>
      ) : (
        <Status result={result} />
      )}
    </div>
  )
}

export function BenchCalculatorDialog({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onInsert?: (insert: CalculatorInsert) => void
}) {
  const [tab, setTab] = useState<Tab>('molarity')

  const [molarity, setMolarity] = useState<MolarityState>({
    target: 'mass',
    mw: '',
    mass: { v: '', u: 'mg' },
    volume: { v: '', u: 'mL' },
    conc: { v: '', u: 'mM' },
  })

  const [dilution, setDilution] = useState<DilutionState>({
    target: 'v1',
    c1: { v: '', u: 'mM' },
    v1: { v: '', u: 'uL' },
    c2: { v: '', u: 'mM' },
    v2: { v: '', u: 'uL' },
  })

  const [convert, setConvert] = useState<ConvertState>({
    kind: 'mass',
    value: '',
    from: 'mg',
    to: 'ug',
    mw: '',
  })

  const [pluginAnswer, setPluginAnswer] = useState<Answer | null>(null)

  const pluginCalculators = useExtensionPoints().operations.filter(
    (item) => item.point === 'calculators',
  )

  const answers = useMemo<Record<Tab, Answer | null>>(
    () => ({
      molarity: molarityAnswer(molarity),
      dilution: dilutionAnswer(dilution),
      convert: convertAnswer(convert),
      plugins: pluginAnswer,
    }),
    [molarity, dilution, convert, pluginAnswer],
  )

  const answer = answers[tab]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('calculators.title')}
          description={t('calculators.description')}
        />
        <DialogBody>
          <Tabs
            mode="state"
            variant="segment"
            label={t('calculators.tabs.ariaLabel')}
            value={tab}
            onValueChange={(k) =>
              setTab(TABS.find((candidate) => candidate === k) ?? tab)
            }
            items={[
              { key: 'molarity', label: t('calculators.tabs.molarity') },
              { key: 'dilution', label: t('calculators.tabs.dilution') },
              { key: 'convert', label: t('calculators.tabs.convert') },
              ...(pluginCalculators.length > 0
                ? [{ key: 'plugins', label: t('calculators.tabs.plugins') }]
                : []),
            ]}
          />
          <div hidden={tab !== 'molarity'}>
            <MolarityPanel
              state={molarity}
              onChange={(patch) =>
                setMolarity((current) => ({ ...current, ...patch }))
              }
            />
          </div>
          <div hidden={tab !== 'dilution'}>
            <DilutionPanel
              state={dilution}
              onChange={(patch) =>
                setDilution((current) => ({ ...current, ...patch }))
              }
            />
          </div>
          <div hidden={tab !== 'convert'}>
            <ConvertPanel
              state={convert}
              onChange={(patch) =>
                setConvert((current) => ({ ...current, ...patch }))
              }
            />
          </div>
          {pluginCalculators.length > 0 ? (
            <div hidden={tab !== 'plugins'}>
              <PluginCalculatorPanel
                calculators={pluginCalculators}
                onAnswer={setPluginAnswer}
              />
            </div>
          ) : null}
          {answer ? (
            <div
              className="rounded-md border border-border bg-surface-muted/40 p-3"
              role="status"
              aria-label={t('calculators.result')}
            >
              <p className="text-label text-fg-muted">{answer.label}</p>
              <p className="text-2xl font-semibold tabular-nums text-fg">
                {formatQuantity(answer.value)} {answer.unitLabel}
              </p>
              {answer.note ? (
                <p className="mt-1 text-label text-fg-muted">{answer.note}</p>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.close')}
          </DialogClose>
          <CopyButton
            variant="secondary"
            disabled={!answer}
            value={() => (answer ? formatQuantity(answer.value) : '')}
            copiedMessage={t('calculators.copied')}
          >
            {t('calculators.copy')}
          </CopyButton>
          {onInsert ? (
            <Button
              variant="primary"
              disabled={!answer}
              onClick={() => {
                if (!answer) return
                onInsert({
                  label: answer.label,
                  value: Number(answer.value.toPrecision(6)),
                  unit: answer.unitLabel,
                  provenance: answer.workings,
                })
                onOpenChange(false)
              }}
            >
              {t('calculators.insert')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
