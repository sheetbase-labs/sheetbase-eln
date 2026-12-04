// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { Sheet, SheetContent } from './sheet'

describe('SheetContent bottom edge', () => {
  afterEach(cleanup)

  it.each(['auto', 'bottom'] as const)(
    'pads a %s sheet clear of the home indicator',
    (side) => {
      render(
        <Sheet open>
          <SheetContent side={side} title="Panel" data-testid="sheet">
            body
          </SheetContent>
        </Sheet>,
      )
      expect(screen.getByTestId('sheet').className).toContain(
        'pb-[var(--kb-safe-bottom,env(safe-area-inset-bottom))]',
      )
    },
  )
})
