import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contextHelpFor } from './context-help-topics'
import { ContextHelp } from './context-help'

const state = vi.hoisted(() => ({ pathname: '/' }))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The help panel reads the router's location; this suite supplies the pathname each topic is asked about.
vi.mock('@tanstack/react-router', () => ({
  useRouterState: ({
    select,
  }: {
    select: (s: { location: { pathname: string } }) => string
  }) => select({ location: { pathname: state.pathname } }),
  Link: ({ to, children }: { to?: string; children?: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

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
  it('points a page with no help written for it at the Help centre', () => {
    state.pathname = '/'
    render(<ContextHelp />)
    fireEvent.click(screen.getByRole('button', { name: 'Help for this page' }))
    expect(
      screen.getByRole('link', { name: 'Help and shortcuts' }),
    ).toBeTruthy()
  })

  it('explains the page and links to the Help centre', () => {
    state.pathname = '/evidence/rev-1'
    render(<ContextHelp />)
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
