import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PreMountPage } from './pre-mount-page'

describe('PreMountPage', () => {
  it('holds the page it first shows inert, because the session replaces it', () => {
    const html = renderToString(
      <PreMountPage>
        <input aria-label="Name" />
      </PreMountPage>,
    )

    expect(html).toMatch(/<div class="contents" inert=""[^>]*><input/)
  })
})
