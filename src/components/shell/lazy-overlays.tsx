import { lazy, Suspense, useState } from 'react'
import type { ComponentProps } from 'react'

import type { SearchPalette as SearchPaletteComponent } from '#/components/search/search-palette'
import type { RegistryShortcutsDialog as ShortcutsDialogComponent } from '#/components/shortcuts/shortcuts-dialog'

const SearchPalette = lazy(() =>
  import('#/components/search/search-palette').then((module) => ({
    default: module.SearchPalette,
  })),
)

const ShortcutsDialog = lazy(() =>
  import('#/components/shortcuts/shortcuts-dialog').then((module) => ({
    default: module.RegistryShortcutsDialog,
  })),
)

function useEverOpen(open: boolean | undefined): boolean {
  const [everOpen, setEverOpen] = useState(Boolean(open))

  if (open && !everOpen) setEverOpen(true)

  return everOpen
}

export function LazySearchPalette(
  props: ComponentProps<typeof SearchPaletteComponent>,
) {
  const mounted = useEverOpen(props.open)

  if (!mounted) return null

  return (
    <Suspense fallback={null}>
      <SearchPalette {...props} />
    </Suspense>
  )
}

export function LazyShortcutsDialog(
  props: ComponentProps<typeof ShortcutsDialogComponent>,
) {
  const mounted = useEverOpen(props.open)

  if (!mounted) return null

  return (
    <Suspense fallback={null}>
      <ShortcutsDialog {...props} />
    </Suspense>
  )
}
