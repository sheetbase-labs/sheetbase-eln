import { RecordLinkValue } from '#/components/datasets/record-link-value'
import type { PreviewCell } from '#/lib/pipelines/result-preview'
import type { RecordLinkLabels } from '#/lib/record-link-labels'

/** One value of a pipeline's result: a linked record by its ID, else as text. */
export function PreviewValue({
  value,
  records,
}: {
  value: PreviewCell | undefined
  records: RecordLinkLabels
}) {
  if (value === null || value === undefined || value === '') return <>—</>

  const text = String(value)

  return records[text] ? (
    <RecordLinkValue value={text} labels={records} />
  ) : (
    <>{text}</>
  )
}
