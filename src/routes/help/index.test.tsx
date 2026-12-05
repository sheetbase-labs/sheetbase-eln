import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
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
    support: {
      hours: 'Mon–Fri, 08:00–18:00 UK time',
      urgent: 'For anything stopping GMP work, contact the IT service desk.',
      diagnostics: [],
      notIncluded: 'Record contents are never included.',
      integrated: false,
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

describe('help release list', () => {
  it('marks only the release the deployment reports', async () => {
    renderHelp()

    const running = await screen.findAllByText('· running here')
    expect(running).toHaveLength(1)
    const entry = screen.getByText('Sheetbase 3.4.0').closest('article')
    expect(within(entry!).getByText('· running here')).toBeTruthy()
  })

  it('claims no running release when the reported version is not listed', () => {
    help.value = helpData('0.0.0-dev')
    renderHelp()

    expect(screen.queryByText('· running here')).toBeNull()
  })
})
