import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SettingsDetail } from './settings-detail'

function phoneScreen(phone: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: phone,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe('SettingsDetail', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('leaves no empty panel while nothing is picked', () => {
    phoneScreen(false)
    render(
      <SettingsDetail label="Unit details" onClose={() => {}}>
        {null}
      </SettingsDetail>,
    )
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('sits beside the list on a wide screen and can be closed', () => {
    phoneScreen(false)
    const onClose = vi.fn()

    render(
      <SettingsDetail label="Unit details" onClose={onClose}>
        <p>vial</p>
      </SettingsDetail>,
    )
    expect(
      screen.getByRole('complementary', { name: 'Unit details' }).textContent,
    ).toBe('vial')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('opens over the list on a phone and can be closed', () => {
    phoneScreen(true)
    const onClose = vi.fn()

    render(
      <SettingsDetail label="Unit details" onClose={onClose}>
        <p>vial</p>
      </SettingsDetail>,
    )
    expect(
      screen.getByRole('dialog', { name: 'Unit details' }).textContent,
    ).toContain('vial')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
