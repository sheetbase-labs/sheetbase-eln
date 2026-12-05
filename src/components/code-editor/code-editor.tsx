import { lazy, Suspense } from 'react'

import type { CodeEditorProps } from './code-editor-view'

export type {
  CodeEditorHandle,
  CodeEditorProps,
  CodeProblem,
  CodeSuggestions,
  CodeToken,
} from './code-editor-view'

const View = lazy(async () => {
  const loaded = await import('./code-editor-view')

  return { default: loaded.CodeEditorView }
})

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense
      fallback={
        <div
          aria-hidden="true"
          className={props.className}
          style={{
            minHeight: props.minHeight ?? '240px',
            border: '1px solid var(--border)',
            borderRadius: 8,
            background: 'var(--surface)',
          }}
        />
      }
    >
      <View {...props} />
    </Suspense>
  )
}
