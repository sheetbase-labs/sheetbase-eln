import type { SheetInstance } from '#/lib/sheet-instance-data'

import { CanonicalSheetEditor } from './canonical-sheet-workspace'

export function AdHocSheetWorkspace({
  instance,
  readOnly = false,
}: {
  instance: SheetInstance
  readOnly?: boolean
}) {
  return (
    <CanonicalSheetEditor
      instance={instance}
      projectId={instance.projectId}
      readOnly={readOnly}
    />
  )
}
