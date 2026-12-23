import { Button } from '#/components/ui/button'
import { unitHintFor } from '#/lib/data-check'
import { t } from '#/copy'

// Shown while someone names a number field "IC50 (nM)": offers to make the
// unit part of the field instead of its name, so the data carries it.
export function UnitFromNameHint({
  label,
  type,
  unit,
  onUse,
}: {
  label: string
  type: string
  unit: string | null | undefined
  onUse: (unit: string) => void
}) {
  const hint = unitHintFor(label, type, unit)

  if (!hint) return null

  return (
    <div
      role="note"
      data-unit-hint
      className="flex flex-wrap items-center gap-2 text-label text-fg-muted"
    >
      <span>{t('settings.dataCheck.hintText', { unit: hint })}</span>
      <Button type="button" size="sm" onClick={() => onUse(hint)}>
        {t('settings.dataCheck.hintAction', { unit: hint })}
      </Button>
    </div>
  )
}
