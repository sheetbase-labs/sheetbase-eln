import { t } from '#/copy'
import { ChartConfigGroup } from './chart-config-group'
import { Input, Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Textarea } from '#/components/ui/textarea'
import { AXIS_SCALES, LEGEND_POSITIONS } from '#/lib/chart-spec'
import type { AxisScale, ChartSpec, LegendPosition } from '#/lib/chart-spec'
import {
  axisRangeProblem,
  legendShown,
  setAxisBound,
  setAxisScale,
  setAxisTitle,
  setAxisUnit,
  setCaption,
  setLegendPosition,
  setLegendVisible,
} from '#/lib/figure-display'
import { ChoiceCheckbox } from '#/components/ui/choice'

// Read when drawn, not when the file loads: the copy isn't ready by then.
function legendLabels(): Record<LegendPosition, string> {
  return {
    right: t('data.figureControls.right'),
    bottom: t('data.figureControls.bottom'),
    top: t('data.figureControls.top'),
    hidden: t('data.figureControls.hidden'),
  }
}

function scaleLabel(scale: AxisScale): string {
  return scale === 'log'
    ? t('data.figureControls.logarithmic')
    : t('data.figureControls.linear')
}

/** What the axis is set to, read while its group is folded. */
function axisSummary(display: ChartSpec['display']['axes']['x']): string {
  const title = display.unit
    ? `${display.label ?? ''} (${display.unit})`.trim()
    : display.label

  return [title, display.scale === 'log' ? scaleLabel('log') : null]
    .filter(Boolean)
    .join(' · ')
}

export function FigureControls({
  spec,
  onSpecChange,
}: {
  spec: ChartSpec
  onSpecChange: (spec: ChartSpec) => void
}) {
  return (
    <div className="flex flex-col">
      {(['x', 'y'] as const).map((axis) => {
        const problem = axisRangeProblem(spec, axis)
        const display = spec.display.axes[axis]
        const name = axis.toUpperCase()

        return (
          <ChartConfigGroup
            key={axis}
            title={t('data.figureControls.axisLegend', { name })}
            summary={axisSummary(display)}
            defaultOpen={Boolean(problem)}
          >
            <Field label={t('data.figureControls.axisTitle', { name })}>
              <Input
                value={display.label ?? ''}
                onChange={(e) =>
                  onSpecChange(setAxisTitle(spec, axis, e.target.value))
                }
              />
            </Field>
            <Field label={t('data.figureControls.axisUnit', { name })}>
              <Input
                value={display.unit ?? ''}
                placeholder={t('data.figureControls.placeholderEGMgMl')}
                onChange={(e) =>
                  onSpecChange(setAxisUnit(spec, axis, e.target.value))
                }
              />
            </Field>
            <Field label={t('data.figureControls.axisScale', { name })}>
              <Select
                value={display.scale}
                onChange={(e) => {
                  const scale = AXIS_SCALES.find(
                    (candidate) => candidate === e.target.value,
                  )

                  if (scale) onSpecChange(setAxisScale(spec, axis, scale))
                }}
              >
                {AXIS_SCALES.map((scale) => (
                  <option key={scale} value={scale}>
                    {scaleLabel(scale)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('data.figureControls.axisMinimum', { name })}>
                <Input
                  inputMode="decimal"
                  value={display.min ?? ''}
                  placeholder={t('data.figureControls.placeholderAuto')}
                  aria-invalid={problem ? true : undefined}
                  onChange={(e) =>
                    onSpecChange(
                      setAxisBound(spec, axis, 'min', e.target.value),
                    )
                  }
                />
              </Field>
              <Field label={t('data.figureControls.axisMaximum', { name })}>
                <Input
                  inputMode="decimal"
                  value={display.max ?? ''}
                  placeholder={t('data.figureControls.placeholderAuto')}
                  aria-invalid={problem ? true : undefined}
                  onChange={(e) =>
                    onSpecChange(
                      setAxisBound(spec, axis, 'max', e.target.value),
                    )
                  }
                />
              </Field>
            </div>
            {problem ? (
              <p role="alert" className="m-0 text-label text-danger-text">
                {problem}
              </p>
            ) : null}
          </ChartConfigGroup>
        )
      })}
      <ChartConfigGroup
        title={t('data.figureControls.legend')}
        summary={
          legendLabels()[
            legendShown(spec)
              ? (spec.display.legend?.position ?? 'right')
              : 'hidden'
          ]
        }
      >
        <ChoiceCheckbox
          variant="plain"
          title={t('data.figureControls.showLegend')}
          checked={legendShown(spec)}
          onCheckedChange={(on) => onSpecChange(setLegendVisible(spec, on))}
        />
        <Field label={t('data.figureControls.legendPosition')}>
          <Select
            value={spec.display.legend?.position ?? 'right'}
            onChange={(e) => {
              const position = LEGEND_POSITIONS.find(
                (candidate) => candidate === e.target.value,
              )

              if (position) onSpecChange(setLegendPosition(spec, position))
            }}
          >
            {LEGEND_POSITIONS.map((position) => (
              <option key={position} value={position}>
                {legendLabels()[position]}
              </option>
            ))}
          </Select>
        </Field>
      </ChartConfigGroup>
      <ChartConfigGroup
        title={t('data.figureControls.caption')}
        summary={spec.display.caption || t('common.states.none')}
      >
        <Textarea
          rows={3}
          aria-label={t('data.figureControls.caption')}
          value={spec.display.caption ?? ''}
          placeholder={t(
            'data.figureControls.placeholderFigureCaptionShownUnder',
          )}
          onChange={(e) => onSpecChange(setCaption(spec, e.target.value))}
        />
      </ChartConfigGroup>
    </div>
  )
}
