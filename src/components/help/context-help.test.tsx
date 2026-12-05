import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it } from 'vitest'

import { contextHelpFor } from './context-help-topics'
import { ContextHelp } from './context-help'

const state = { pathname: '/' }

async function renderHelp() {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <ContextHelp /> }),
    history: createMemoryHistory({ initialEntries: [state.pathname] }),
  })

  await router.load()

  return render(<RouterProvider router={router} />)
}

afterEach(() => {
  cleanup()
  state.pathname = '/'
})

describe('contextHelpFor', () => {
  it('matches the most specific page first', () => {
    expect(contextHelpFor('/pipelines/runs/abc')?.title).toBe('Pipeline run')
    expect(contextHelpFor('/pipelines/def-1/steps')?.title).toBe('Pipelines')
    expect(contextHelpFor('/settings/workspace/clients')?.title).toBe('Clients')
  })

  it('does not match a path that only shares a prefix of letters', () => {
    expect(contextHelpFor('/searching')).toBeNull()
    expect(contextHelpFor('/')).toBeNull()
  })
})

describe('ContextHelp', () => {
  it('points a page with no help written for it at the Help centre', async () => {
    state.pathname = '/'
    await renderHelp()
    fireEvent.click(screen.getByRole('button', { name: 'Help for this page' }))
    expect(
      screen.getByRole('link', { name: 'Help and shortcuts' }),
    ).toBeTruthy()
  })

  it('explains the page and links to the Help centre', async () => {
    state.pathname = '/evidence/rev-1'
    await renderHelp()
    fireEvent.click(screen.getByRole('button', { name: 'Help for this page' }))
    expect(screen.getByText('Signed evidence')).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: 'Help and shortcuts' })
        .getAttribute('href'),
    ).toBe('/help')
    expect(
      screen.getByRole('link', {
        name: 'How records, reviews and signatures work',
      }),
    ).toBeTruthy()
  })
})
