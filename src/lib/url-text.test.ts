import { parseSearchWith } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { urlTextParam } from './url-text'

// The way the router reads an address.
const parseAddress = parseSearchWith(JSON.parse)
const search = z.object({ q: urlTextParam })

describe('urlTextParam', () => {
  it.each([
    ['?q=54988', '54988'],
    ['?q=%2254988%22', '54988'],
    ['?q=0418', '0418'],
    ['?q=L-54988', 'L-54988'],
    // Too long a number to have kept its digits, then other shapes.
    ['?q=12345678901234567890', undefined],
    ['?q=true', undefined],
    ['', undefined],
  ])('reads %s as %s', (address, text) => {
    expect(search.parse(parseAddress(address)).q).toBe(text)
  })
})
