import { isRedirect } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { Route } from './reviews'

describe('/reviews', () => {
  it('opens the Inbox filtered to reviews', () => {
    let thrown: unknown

    try {
      Route.options.beforeLoad?.(
        z
          .custom<
            NonNullable<
              Parameters<NonNullable<typeof Route.options.beforeLoad>>[0]
            >
          >()
          .parse({}),
      )
    } catch (error) {
      thrown = error
    }

    expect(isRedirect(thrown)).toBe(true)
    // SAFETY: `isRedirect` above established that `thrown` is a redirect, which carries its navigation options.
    expect((thrown as { options: unknown }).options).toMatchObject({
      to: '/inbox',
      search: { tab: 'needs-action', type: 'reviews' },
    })
  })
})
