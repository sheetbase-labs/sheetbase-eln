import { CodeEditor } from '#/components/code-editor/code-editor'
import { sqlTokens } from '#/lib/pipelines/code-tokens'

const LINE = 19
const FRAME = 18

export function SqlEditor({
  value,
  onChange,
  rows = 6,
  ...props
}: {
  value: string
  onChange: (text: string) => void
  'aria-label': string
  rows?: number
  readOnly?: boolean
  maxLength?: number
  onBlur?: () => void
}) {
  return (
    <CodeEditor
      value={value}
      onChange={onChange}
      ariaLabel={props['aria-label']}
      readOnly={props.readOnly}
      maxLength={props.maxLength}
      onBlur={props.onBlur}
      highlight={sqlTokens}
      lineNumbers={false}
      minHeight={`${rows * LINE + FRAME}px`}
    />
  )
}
