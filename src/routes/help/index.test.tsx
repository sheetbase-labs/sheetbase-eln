import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ShortcutProvider } from '#/components/shortcuts/shortcut-provider'
import * as helpModule from '#/lib/help'

import { Route } from './index'

const help = vi.hoisted<{ value: helpModule.HelpData | undefined }>(() => ({
  value: undefined,
}))

function helpData(version: string): helpModule.HelpData {
  return {
    release: {
      version,
      build: version,
      released: '',
      validation: { tone: 'ok', label: 'Validated', detail: 'Validated.' },
      statement: '21 CFR Part 11 / EU GMP Annex 11 controlled system',
    },
  }
}

beforeEach(() => {
  help.value = helpData('3.4.0')
  vi.spyOn(helpModule, 'useHelp').mockImplementation(() => {
    const value = help.value

    if (!value) throw new Error('help fixture required')

    return value
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderHelp() {
  const HelpCentre = Route.options.component

  if (!HelpCentre) throw new Error('the help route declares no component')

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/help/',
    component: HelpCentre,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/help/'] }),
  })

  return render(
    <ShortcutProvider definitions={[]}>
      <RouterProvider router={router} />
    </ShortcutProvider>,
  )
}

describe('help page content', () => {
  it('shows no invented release notes or support hours', () => {
    renderHelp()

    expect(screen.queryByText(/3\.3\.2|CC-2026|Validated/)).toBeNull()
    expect(screen.queryByText(/08:00|IT service desk/)).toBeNull()
    expect(screen.queryByText('Release notes')).toBeNull()
  })
})
