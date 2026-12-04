import { useMemo } from 'react'

import { t } from '#/copy'
import { CodeEditor } from './code-editor'
import type { CodeEditorHandle, CodeProblem } from './code-editor'
import { jsonProblem, jsonTokens } from '#/lib/code-json'

export function JsonEditor({
  value,
  onChange,
  ariaLabel,
  accepts = 'any',
  rows = 6,
  readOnly,
  placeholder,
  onBlur,
  ref,
  lineNumbers = false,
}: {
  value: string
  onChange?: (text: string) => void
  ariaLabel: string

  accepts?: 'object' | 'any'
  rows?: number
  readOnly?: boolean
  placeholder?: string
  onBlur?: () => void
  ref?: React.Ref<CodeEditorHandle>
  lineNumbers?: boolean
}) {
  const problems = useMemo<CodeProblem[]>(() => {
    const found = jsonProblem(value, accepts)

    if (!found) return []

    return [
      {
        line: found.spot.line,
        column: found.spot.column,
        length: 1,
        title: t('common.codeEditor.lineN', { line: found.spot.line }),
        message:
          found.reason === 'notObject'
            ? t('common.codeEditor.notAnObject')
            : t('common.codeEditor.notJson'),
      },
    ]
  }, [value, accepts])

  return (
    <CodeEditor
      ref={ref}
      value={value}
      onChange={onChange}
      ariaLabel={ariaLabel}
      readOnly={readOnly}
      placeholder={placeholder}
      onBlur={onBlur}
      highlight={jsonTokens}
      problems={problems}
      lineNumbers={lineNumbers}
      minHeight={`${rows * 19 + 18}px`}
    />
  )
}
