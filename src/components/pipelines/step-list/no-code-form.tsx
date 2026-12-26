import { Fragment, useId } from 'react'

import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import {
  BoardButton,
  BoardInput,
  BoardSelect,
} from '#/features/pipelines/board/board'
import {
  CONDITION_OPERATORS,
  FORMULA_OPERATORS,
  MAX_CONDITIONS,
  MAX_RANGES,
  MAX_TERMS,
  VALUELESS_OPERATORS,
} from '#/lib/pipelines/no-code/forms'
import type {
  CalculateForm,
  CheckRangesForm,
  Condition,
  FilterForm,
  FlagForm,
  JoinForm,
  NoCodeForm,
  NoCodeKind,
} from '#/lib/pipelines/no-code/forms'
import {
  formulaSymbolFor,
  operatorLabel,
} from '#/lib/pipelines/no-code/summary'
import { ChoiceCheckbox } from '#/components/ui/choice'
import { Input } from '#/components/ui/input'
import { readList, readNumber, useDraftText } from '../use-draft-text'
import { useEditorRows } from '../use-editor-rows'
import { ColumnField } from './column-field'

export function NoCodeFormFields({
  kind,
  form,
  onChange,
  columns,
  textColumns = [],
  inputs,
  inputColumns,
}: {
  kind: NoCodeKind
  form: NoCodeForm
  onChange: (form: NoCodeForm) => void

  columns: string[]
  /** Columns that hold words, where "1" is text and not a number. */
  textColumns?: readonly string[]
  inputs: Array<{ name: string }>

  inputColumns: Record<string, string[]>
}) {
  const listId = useId()

  return (
    <>
      <datalist id={listId}>
        {columns.map((column) => (
          <option key={column} value={column} />
        ))}
      </datalist>
      {kind === 'filter' ? (
        <ConditionRows
          // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
          form={form as FilterForm}
          onChange={onChange}
          columns={columns}
          textColumns={textColumns}
          lead={t('data.stepList.keepRowsThat')}
        />
      ) : null}
      {kind === 'flag' ? (
        <FlagFields
          // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
          form={form as FlagForm}
          onChange={onChange}
          columns={columns}
          textColumns={textColumns}
        />
      ) : null}
      {kind === 'join' ? (
        <JoinFields
          // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
          form={form as JoinForm}
          onChange={onChange}
          columns={columns}
          inputs={inputs}
          inputColumns={inputColumns}
        />
      ) : null}
      {kind === 'calculate' ? (
        <CalculateFields
          // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
          form={form as CalculateForm}
          onChange={onChange}
          listId={listId}
        />
      ) : null}
      {kind === 'check_ranges' ? (
        <RangeFields
          // SAFETY: the step kind names the shape of its form, checked by parseNoCodeForm.
          form={form as CheckRangesForm}
          onChange={onChange}
          columns={columns}
        />
      ) : null}
    </>
  )
}

function Row({
  label,
  htmlFor,
  children,
}: {
  label: string
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="frow">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  )
}

/** A value for a text column is compared as text, even when it is digits. */
function asWritten(
  { text: _text, ...condition }: Condition,
  textColumns: readonly string[],
): Condition {
  return textColumns.includes(condition.column)
    ? { ...condition, text: true }
    : condition
}

function ConditionRows({
  form,
  onChange,
  columns,
  textColumns,
  lead,
}: {
  form: { match: 'all' | 'any'; conditions: Condition[] }
  onChange: (form: FilterForm) => void
  columns: readonly string[]
  textColumns: readonly string[]
  lead: string
}) {
  const { rows, change } = useEditorRows(form.conditions, (conditions) =>
    onChange({ ...form, conditions }),
  )

  const set = (index: number, patch: Partial<Condition>) =>
    change(
      form.conditions.map((c, i) =>
        i === index ? asWritten({ ...c, ...patch }, textColumns) : c,
      ),
    )

  return (
    <Row label={lead}>
      <div className="flex flex-col gap-1.5">
        {form.conditions.length > 1 ? (
          <BoardSelect
            className="w-[220px]"
            aria-label={t('data.stepList.matchAria')}
            value={form.match}
            onChange={(e) =>
              onChange({
                ...form,
                match: e.target.value === 'any' ? 'any' : 'all',
              })
            }
          >
            <option value="all">{t('data.stepList.matchAll')}</option>
            <option value="any">{t('data.stepList.matchAny')}</option>
          </BoardSelect>
        ) : null}
        {rows.map(({ id, value: condition }, index) => (
          <div key={id} className="flex flex-wrap items-center gap-1.5">
            <ColumnField
              label={t('data.stepList.conditionColumn', { n: index + 1 })}
              value={condition.column}
              columns={columns}
              onChange={(column) => set(index, { column })}
            />
            <BoardSelect
              className="w-[130px]"
              aria-label={t('data.stepList.conditionOperator', {
                n: index + 1,
              })}
              value={condition.op}
              onChange={(e) => {
                const op = CONDITION_OPERATORS.find((o) => o === e.target.value)

                if (op) set(index, { op })
              }}
            >
              {CONDITION_OPERATORS.map((op) => (
                <option key={op} value={op}>
                  {operatorLabel(op)}
                </option>
              ))}
            </BoardSelect>
            {VALUELESS_OPERATORS.includes(condition.op) ? null : (
              <BoardInput
                className="w-[120px]"
                aria-label={t('data.stepList.conditionValue', { n: index + 1 })}
                value={condition.value ?? ''}
                onChange={(e) => set(index, { value: e.target.value })}
              />
            )}
            <BoardButton
              size="sm"
              variant="quiet"
              aria-label={t('data.stepList.removeCondition', { n: index + 1 })}
              disabled={form.conditions.length === 1}
              onClick={() => {
                const next = form.conditions.filter((_, i) => i !== index)

                change(next, next)
              }}
            >
              {t('common.actions.remove')}
            </BoardButton>
          </div>
        ))}
        <div>
          <BoardButton
            size="sm"
            variant="quiet"
            icon="plus"
            disabled={form.conditions.length >= MAX_CONDITIONS}
            onClick={() =>
              change([...form.conditions, { column: '', op: 'eq', value: '' }])
            }
          >
            {t('data.stepList.addCondition')}
          </BoardButton>
        </div>
      </div>
    </Row>
  )
}

function FlagFields({
  form,
  onChange,
  columns,
  textColumns,
}: {
  form: FlagForm
  onChange: (form: NoCodeForm) => void
  columns: readonly string[]
  textColumns: readonly string[]
}) {
  const id = useId()

  return (
    <>
      <Row label={t('data.stepList.newColumn')} htmlFor={id}>
        <BoardInput
          id={id}
          mono
          value={form.column}
          onChange={(e) => onChange({ ...form, column: e.target.value })}
        />
      </Row>
      <ConditionRows
        form={form}
        columns={columns}
        textColumns={textColumns}
        lead={t('data.stepList.flagRowsThat')}
        onChange={(next) => onChange({ ...form, ...next })}
      />
    </>
  )
}

function JoinFields({
  form,
  onChange,
  columns,
  inputs,
  inputColumns,
}: {
  form: JoinForm
  onChange: (form: NoCodeForm) => void
  columns: readonly string[]
  inputs: Array<{ name: string }>
  inputColumns: Record<string, string[]>
}) {
  const withId = useId()
  const known = inputColumns[form.with] ?? []

  const { rows, change } = useEditorRows(form.keys, (keys) =>
    onChange({ ...form, keys }),
  )

  const joinedOn = new Set(form.keys.map((key) => key.right))
  const brought = new Set(form.bring)

  const bring = useDraftText(form.bring, (names) => names.join(', '), readList)

  return (
    <>
      <Row label={t('data.stepList.joinWith')} htmlFor={withId}>
        <div className="flex flex-wrap items-center gap-2">
          <BoardSelect
            id={withId}
            className="w-[200px]"
            value={form.with}
            onChange={(e) => onChange({ ...form, with: e.target.value })}
          >
            <option value="">{t('data.stepList.chooseInput')}</option>
            {inputs.map((input) => (
              <option key={input.name} value={input.name}>
                {input.name}
              </option>
            ))}
          </BoardSelect>
          <BoardSelect
            className="w-[160px]"
            aria-label={t('data.stepList.joinKind')}
            value={form.type}
            onChange={(e) =>
              onChange({
                ...form,
                type: e.target.value === 'inner' ? 'inner' : 'left',
              })
            }
          >
            <option value="left">{t('data.stepList.joinLeft')}</option>
            <option value="inner">{t('data.stepList.joinInner')}</option>
          </BoardSelect>
        </div>
      </Row>
      <Row label={t('data.stepList.whereMatches')}>
        <div className="flex flex-col gap-1.5">
          {rows.map(({ id, value: key }, index) => (
            <div key={id} className="flex flex-wrap items-center gap-1.5">
              <ColumnField
                label={t('data.stepList.joinLeftColumn', { n: index + 1 })}
                value={key.left}
                columns={columns}
                onChange={(column) =>
                  change(
                    form.keys.map((k, i) =>
                      i === index ? { ...k, left: column } : k,
                    ),
                  )
                }
              />
              <span className="text-fg-muted">=</span>
              <ColumnField
                label={t('data.stepList.joinRightColumn', { n: index + 1 })}
                value={key.right}
                columns={known}
                onChange={(column) =>
                  change(
                    form.keys.map((k, i) =>
                      i === index ? { ...k, right: column } : k,
                    ),
                  )
                }
              />
              <BoardButton
                size="sm"
                variant="quiet"
                disabled={form.keys.length === 1}
                aria-label={t('data.stepList.removeJoinKey', { n: index + 1 })}
                onClick={() => {
                  const next = form.keys.filter((_, i) => i !== index)

                  change(next, next)
                }}
              >
                {t('common.actions.remove')}
              </BoardButton>
            </div>
          ))}
          <div>
            <BoardButton
              size="sm"
              variant="quiet"
              icon="plus"
              disabled={form.keys.length >= 10}
              onClick={() => change([...form.keys, { left: '', right: '' }])}
            >
              {t('data.stepList.addJoinKey')}
            </BoardButton>
          </div>
        </div>
      </Row>
      <Row label={t('data.stepList.bringIn')}>
        {known.length ? (
          <div
            role="group"
            aria-label={t('data.stepList.bringInAria')}
            className="flex flex-wrap gap-x-4 gap-y-1.5 py-1"
          >
            {known
              .filter((column) => !joinedOn.has(column))
              .map((column) => (
                <ChoiceCheckbox
                  key={column}
                  variant="plain"
                  title={column}
                  checked={brought.has(column)}
                  onCheckedChange={(on) =>
                    onChange({
                      ...form,
                      bring: on
                        ? [...form.bring, column]
                        : form.bring.filter((c) => c !== column),
                    })
                  }
                />
              ))}
          </div>
        ) : (
          <BoardInput
            mono
            aria-label={t('data.stepList.bringInAria')}
            placeholder={t('data.stepList.bringInPlaceholder')}
            value={bring.text}
            onChange={(e) =>
              onChange({ ...form, bring: bring.read(e.target.value) })
            }
          />
        )}
      </Row>
    </>
  )
}

type Term = CalculateForm['terms'][number]

function readTerm(text: string): Term {
  const number = readNumber(text)

  return number === undefined ? { column: text } : { number }
}

function TermInput({
  term,
  index,
  listId,
  onChange,
}: {
  term: Term
  index: number
  listId: string
  onChange: (term: Term) => void
}) {
  const { op, column, number } = term

  const { text, read } = useDraftText<Term>(
    number === undefined ? { column: column ?? '' } : { number },
    (value) => value.column ?? (value.number ?? '').toString(),
    readTerm,
  )

  return (
    <Input
      list={listId}
      className="col"
      aria-label={t('data.stepList.termValue', { n: index + 1 })}
      placeholder={t('data.stepList.termPlaceholder')}
      value={text}
      onChange={(e) => {
        const next = read(e.target.value)

        onChange(op ? { op, ...next } : next)
      }}
    />
  )
}

function CalculateFields({
  form,
  onChange,
  listId,
}: {
  form: CalculateForm
  onChange: (form: NoCodeForm) => void
  listId: string
}) {
  const nameId = useId()

  const { rows, change } = useEditorRows(form.terms, (terms) =>
    onChange({ ...form, terms }),
  )

  const setTerm = (index: number, patch: Term) =>
    change(form.terms.map((term, i) => (i === index ? patch : term)))

  return (
    <>
      <Row label={t('data.stepList.newColumn')} htmlFor={nameId}>
        <BoardInput
          id={nameId}
          mono
          value={form.column}
          onChange={(e) => onChange({ ...form, column: e.target.value })}
        />
      </Row>
      <Row label={t('data.stepList.formula')}>
        <div
          role="group"
          aria-label={t('data.stepList.formula')}
          className="pb-expr"
        >
          {rows.map(({ id, value: term }, index) => (
            <Fragment key={id}>
              {index > 0 ? (
                <Select
                  aria-label={t('data.stepList.termOperator', { n: index + 1 })}
                  value={term.op ?? '+'}
                  onChange={(e) => {
                    const op = FORMULA_OPERATORS.find(
                      (o) => o === e.target.value,
                    )

                    if (op) setTerm(index, { ...term, op })
                  }}
                >
                  {FORMULA_OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {formulaSymbolFor(op)}
                    </option>
                  ))}
                </Select>
              ) : null}
              <TermInput
                term={term}
                index={index}
                listId={listId}
                onChange={(next) => setTerm(index, next)}
              />
              {form.terms.length > 1 ? (
                <button
                  type="button"
                  className="op rm"
                  aria-label={t('data.stepList.removeTerm', { n: index + 1 })}
                  onClick={() => {
                    const kept = form.terms.filter((_, i) => i !== index)

                    change(
                      kept.map((tm, i) =>
                        i === 0 ? { column: tm.column, number: tm.number } : tm,
                      ),
                      kept,
                    )
                  }}
                >
                  ×
                </button>
              ) : null}
            </Fragment>
          ))}
          <button
            type="button"
            className="add"
            disabled={form.terms.length >= MAX_TERMS}
            onClick={() => change([...form.terms, { op: '+', column: '' }])}
          >
            {t('data.stepList.addTerm')}
          </button>
        </div>
      </Row>
      <Row label={t('data.stepList.roundAndUnit')}>
        <div className="flex flex-wrap gap-2">
          <BoardSelect
            className="w-[150px]"
            aria-label={t('data.stepList.roundTo')}
            value={form.places === null ? '' : String(form.places)}
            onChange={(e) =>
              onChange({
                ...form,
                places: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          >
            <option value="">{t('data.stepList.noRounding')}</option>
            {[0, 1, 2, 3, 4].map((places) => (
              <option key={places} value={places}>
                {t('data.stepList.decimalPlaces', { count: places })}
              </option>
            ))}
          </BoardSelect>
          <BoardInput
            className="w-[90px]"
            aria-label={t('data.stepList.unit')}
            placeholder={t('data.stepList.unit')}
            value={form.unit ?? ''}
            onChange={(e) => {
              const { unit: _unit, ...rest } = form

              onChange(
                e.target.value ? { ...rest, unit: e.target.value } : rest,
              )
            }}
          />
        </div>
      </Row>
    </>
  )
}

function LimitInput({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string
  placeholder: string
  value: number | undefined
  onChange: (value: number | undefined) => void
}) {
  const { text, read } = useDraftText(
    value,
    (limit) => limit?.toString() ?? '',
    readNumber,
  )

  return (
    <BoardInput
      className="h-7 w-[84px] text-caption"
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => onChange(read(e.target.value))}
    />
  )
}

function RangeFields({
  form,
  onChange,
  columns,
}: {
  form: CheckRangesForm
  onChange: (form: NoCodeForm) => void
  columns: readonly string[]
}) {
  const { rows, change } = useEditorRows(form.ranges, (ranges) =>
    onChange({ ...form, ranges }),
  )

  const setRange = (index: number, next: CheckRangesForm['ranges'][number]) =>
    change(form.ranges.map((r, i) => (i === index ? next : r)))

  return (
    <>
      <Row label={t('data.stepList.checkColumns')}>
        <div className="flex flex-col gap-1.5">
          {rows.map(({ id, value: range }, index) => (
            <div key={id} className="flex flex-wrap items-center gap-1.5">
              <ColumnField
                label={t('data.stepList.rangeColumn', { n: index + 1 })}
                value={range.column}
                columns={columns}
                onChange={(column) => setRange(index, { ...range, column })}
              />
              <LimitInput
                label={t('data.stepList.rangeMin', { n: index + 1 })}
                placeholder={t('data.stepList.rangeMinPlaceholder')}
                value={range.min}
                onChange={(min) => {
                  const { min: _min, ...rest } = range

                  setRange(index, min === undefined ? rest : { ...rest, min })
                }}
              />
              <span className="text-fg-muted">–</span>
              <LimitInput
                label={t('data.stepList.rangeMax', { n: index + 1 })}
                placeholder={t('data.stepList.rangeMaxPlaceholder')}
                value={range.max}
                onChange={(max) => {
                  const { max: _max, ...rest } = range

                  setRange(index, max === undefined ? rest : { ...rest, max })
                }}
              />
              <BoardButton
                size="sm"
                variant="quiet"
                disabled={form.ranges.length === 1}
                aria-label={t('data.stepList.removeRange', { n: index + 1 })}
                onClick={() => {
                  const next = form.ranges.filter((_, i) => i !== index)

                  change(next, next)
                }}
              >
                {t('common.actions.remove')}
              </BoardButton>
            </div>
          ))}
          <div>
            <BoardButton
              size="sm"
              variant="quiet"
              icon="plus"
              disabled={form.ranges.length >= MAX_RANGES}
              onClick={() => change([...form.ranges, { column: '' }])}
            >
              {t('data.stepList.addRange')}
            </BoardButton>
          </div>
        </div>
      </Row>
      <Row label={t('data.stepList.passOn')}>
        <BoardSelect
          className="w-[260px]"
          aria-label={t('data.stepList.passOn')}
          value={form.keep}
          onChange={(e) =>
            onChange({
              ...form,
              keep: e.target.value === 'outside' ? 'outside' : 'all',
            })
          }
        >
          <option value="all">{t('data.stepList.passAll')}</option>
          <option value="outside">{t('data.stepList.passOutside')}</option>
        </BoardSelect>
      </Row>
    </>
  )
}
