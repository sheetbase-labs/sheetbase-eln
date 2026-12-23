import { Textarea } from '#/components/ui/textarea'
import { Field } from '#/components/ui/input'
import { t } from '#/copy'
import type { PlateFormat } from '#/lib/plate-map'

import { PlateLayoutTemplates } from './plate-layout-templates'
import { ChoiceCheckbox } from '#/components/ui/choice'

export function PlateTextFields({
  data,
  onData,
  layout,
  onLayout,
  format,
  noWellColumn,
  analyseNow,
  onAnalyseNow,
  showNotebook,
  addToNotebook,
  onAddToNotebook,
}: {
  data: string
  onData: (value: string) => void
  layout: string
  onLayout: (value: string) => void
  format: PlateFormat | null
  noWellColumn: boolean
  analyseNow: boolean
  onAnalyseNow: (value: boolean) => void
  showNotebook: boolean
  addToNotebook: boolean
  onAddToNotebook: (value: boolean) => void
}) {
  return (
    <>
      <Field
        label={t('plates.form.data')}
        hint={t('plates.form.dataHint')}
        error={noWellColumn ? t('plates.form.noWellColumn') : null}
      >
        <Textarea
          rows={5}
          className="mono text-label"
          value={data}
          placeholder={t('plates.form.dataPlaceholder')}
          onChange={(e) => onData(e.target.value)}
        />
      </Field>
      <Field label={t('plates.form.layout')} hint={t('plates.form.layoutHint')}>
        <Textarea
          rows={3}
          className="mono text-label"
          value={layout}
          placeholder={t('plates.form.layoutPlaceholder')}
          onChange={(e) => onLayout(e.target.value)}
        />
      </Field>
      <PlateLayoutTemplates
        layout={layout}
        format={format}
        onLayout={onLayout}
      />
      <div className="flex flex-col gap-1.5">
        <ChoiceCheckbox
          variant="plain"
          title={t('plates.form.analyseNow')}
          checked={analyseNow}
          onCheckedChange={(v) => onAnalyseNow(v === true)}
        />
        {showNotebook ? (
          <ChoiceCheckbox
            variant="plain"
            title={t('features.plateRuns.form.addToNotebook')}
            checked={addToNotebook}
            onCheckedChange={(v) => onAddToNotebook(v === true)}
          />
        ) : null}
      </div>
    </>
  )
}
