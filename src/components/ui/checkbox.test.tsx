import { readFileSync } from 'node:fs'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contrastRatio, oklchToSrgb } from '#/lib/contrast'
import type { Oklch } from '#/lib/contrast'
import { Checkbox } from './checkbox'

afterEach(cleanup)

describe('Checkbox', () => {
  it('is the control its wrapping label labels', () => {
    render(
      <label>
        <Checkbox />
        Start the experiment now
      </label>,
    )

    const box = screen.getByRole('checkbox')
    expect(box.closest('label')?.control).toBe(box)
    expect(
      screen.getByRole('checkbox', { name: 'Start the experiment now' }),
    ).toBe(box)
  })

  it('toggles from the control and from the label text', async () => {
    const user = userEvent.setup()
    const onCheckedChange = vi.fn()
    render(
      <label>
        <Checkbox onCheckedChange={onCheckedChange} />
        Start the experiment now
      </label>,
    )

    await user.click(screen.getByRole('checkbox'))
    expect(onCheckedChange).toHaveBeenLastCalledWith(true, expect.anything())

    await user.click(screen.getByText('Start the experiment now'))
    expect(onCheckedChange).toHaveBeenLastCalledWith(false, expect.anything())
  })

  it('tells part ticked from ticked', () => {
    const { rerender } = render(
      <Checkbox checked={false} indeterminate aria-label="All" />,
    )

    const box = screen.getByRole('checkbox')

    expect(box.getAttribute('aria-checked')).toBe('mixed')
    const part = box.innerHTML

    rerender(<Checkbox checked aria-label="All" />)
    expect(box.getAttribute('aria-checked')).toBe('true')
    expect(box.innerHTML).not.toBe(part)
  })

  it('toggles with the keyboard when it has focus', async () => {
    const user = userEvent.setup()
    const onCheckedChange = vi.fn()
    render(<Checkbox onCheckedChange={onCheckedChange} aria-label="Approve" />)

    await user.tab()
    const box = screen.getByRole('checkbox')
    expect(document.activeElement).toBe(box)
    await user.keyboard(' ')
    expect(onCheckedChange).toHaveBeenLastCalledWith(true, expect.anything())
  })
})

const styles = readFileSync('src/styles.css', 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

function declarations(selector: string): Map<string, string> {
  const found = new Map<string, string>()
  let from = 0

  for (;;) {
    const start = styles.indexOf(`${selector} {`, from)

    if (start === -1) break
    const end = styles.indexOf('}', start)

    for (const match of styles
      .slice(start, end)
      .matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      found.set(match[1], match[2].trim())
    }

    from = end
  }

  expect(
    found.size,
    `${selector} declarations in src/styles.css`,
  ).toBeGreaterThan(0)

  return found
}

function utilityColour(utility: string, theme: 'light' | 'dark'): Oklch {
  const themeVars = declarations('@theme inline')
  const rootVars = declarations(':root')
  const darkVars = declarations('.dark')
  const vars = new Map([...rootVars, ...(theme === 'dark' ? darkVars : [])])

  let value = themeVars.get(`--color-${utility}`)
  expect(value, `--color-${utility} in the @theme inline block`).toBeTruthy()

  for (let hop = 0; hop < 4 && value?.startsWith('var('); hop += 1) {
    value = vars.get(value.slice('var('.length, value.indexOf(')')))
  }

  const channels = value?.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)/)
  expect(channels, `an oklch value for ${utility}`).toBeTruthy()

  return {
    L: Number(channels![1]),
    C: Number(channels![2]),
    h: Number(channels![3]),
  }
}

function painted(
  element: Element,
  property: 'bg' | 'text',
  theme: 'light' | 'dark',
): Oklch | null {
  const themeVars = declarations('@theme inline')

  const candidates = [...element.classList].flatMap((name) => {
    const parts = name.split(':')
    const utility = parts.at(-1) ?? ''
    const variants = parts.slice(0, -1)

    if (!variants.every((variant) => element.hasAttribute(variant))) return []

    if (!utility.startsWith(`${property}-`)) return []
    const token = utility.slice(property.length + 1)

    if (!themeVars.has(`--color-${token}`)) return []

    return [{ token, specificity: variants.length + 1 }]
  })

  if (!candidates.length) return null

  const winner = candidates.reduce((best, candidate) =>
    candidate.specificity >= best.specificity ? candidate : best,
  )

  return utilityColour(winner.token, theme)
}

describe('Checkbox — the mixed state paints a visible mark', () => {
  it.each(['light', 'dark'] as const)(
    'fills the box and paints the tick against it (%s)',
    (theme) => {
      render(<Checkbox indeterminate aria-label="Select all rows" />)
      const box = screen.getByRole('checkbox')

      expect(box.getAttribute('aria-checked')).toBe('mixed')
      expect(box.hasAttribute('data-indeterminate')).toBe(true)

      const fill = painted(box, 'bg', theme)
      const ink = painted(box, 'text', theme)
      expect(fill, 'a background colour for the mixed box').not.toBeNull()
      expect(ink, 'an ink colour for the mark').not.toBeNull()

      expect(
        contrastRatio(oklchToSrgb(ink!), oklchToSrgb(fill!)),
      ).toBeGreaterThanOrEqual(3)

      expect(oklchToSrgb(fill!)).not.toEqual(
        oklchToSrgb(utilityColour('surface', theme)),
      )
    },
  )

  it('keeps the fill and the mark on a set box that is also disabled', () => {
    render(
      <div>
        <Checkbox defaultChecked disabled aria-label="Checked and disabled" />
        <Checkbox indeterminate disabled aria-label="Mixed and disabled" />
      </div>,
    )
    const [checked, mixed] = screen.getAllByRole('checkbox')
    expect(checked.hasAttribute('data-disabled')).toBe(true)
    expect(mixed.hasAttribute('data-disabled')).toBe(true)

    const primary = utilityColour('primary', 'light')

    for (const box of [checked, mixed]) {
      const fill = painted(box, 'bg', 'light')
      const ink = painted(box, 'text', 'light')
      expect(oklchToSrgb(fill!)).toEqual(oklchToSrgb(primary))
      expect(
        contrastRatio(oklchToSrgb(ink!), oklchToSrgb(fill!)),
      ).toBeGreaterThanOrEqual(3)
    }
  })

  it('leaves the unchecked and checked paint as they were', () => {
    const unchecked = render(<Checkbox aria-label="Unchecked" />)
    const uncheckedBox = screen.getByRole('checkbox')
    expect(oklchToSrgb(painted(uncheckedBox, 'bg', 'light')!)).toEqual(
      oklchToSrgb(utilityColour('surface', 'light')),
    )
    unchecked.unmount()

    render(<Checkbox defaultChecked aria-label="Checked" />)
    expect(
      oklchToSrgb(painted(screen.getByRole('checkbox'), 'bg', 'light')!),
    ).toEqual(oklchToSrgb(utilityColour('primary', 'light')))
  })

  it('still fades a disabled box that has nothing set', () => {
    render(<Checkbox disabled aria-label="Disabled" />)
    expect(
      oklchToSrgb(painted(screen.getByRole('checkbox'), 'bg', 'light')!),
    ).toEqual(oklchToSrgb(utilityColour('surface-disabled', 'light')))
  })
})
