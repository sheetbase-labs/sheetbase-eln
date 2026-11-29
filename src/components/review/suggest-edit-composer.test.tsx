import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SuggestionBody } from '#/components/comments/suggestion-body'
import { encodeSuggestion, parseSuggestion } from '#/lib/review-suggestion'

import { SuggestEditComposer } from './suggest-edit-composer'

afterEach(() => cleanup())

describe('SuggestEditComposer', () => {
  it('adds nothing until the words are changed, then adds the suggestion', () => {
    const onAdd = vi.fn()
    render(
      <SuggestEditComposer quote="5 min" onAdd={onAdd} onCancel={vi.fn()} />,
    )

    const add = screen.getByRole('button', { name: 'Add to review' })
    expect(add).toHaveProperty('disabled', true)

    fireEvent.change(screen.getByLabelText('Replace with'), {
      target: { value: '10 min' },
    })
    fireEvent.change(screen.getByLabelText('Why? Optional.'), {
      target: { value: 'Matches the protocol.' },
    })
    fireEvent.click(add)

    expect(onAdd).toHaveBeenCalledTimes(1)
    const body = String(onAdd.mock.calls[0][0])

    expect(parseSuggestion(body)).toEqual({
      quote: '5 min',
      replacement: '10 min',
      note: 'Matches the protocol.',
    })
  })

  it('can suggest removing the words', () => {
    const onAdd = vi.fn()
    render(
      <SuggestEditComposer quote="twice" onAdd={onAdd} onCancel={vi.fn()} />,
    )

    fireEvent.change(screen.getByLabelText('Replace with'), {
      target: { value: '' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add to review' }))

    expect(parseSuggestion(String(onAdd.mock.calls[0][0]))?.replacement).toBe(
      '',
    )
  })
})

describe('SuggestionBody', () => {
  it('shows the old words struck beside the new, and a plain comment as it is', () => {
    render(
      <>
        <SuggestionBody
          body={encodeSuggestion({
            quote: 'old words',
            replacement: 'new words',
            note: '',
          })}
        />
        <SuggestionBody body="Just a comment" />
      </>,
    )

    expect(screen.getByText('old words').tagName).toBe('DEL')
    expect(screen.getByText('new words').tagName).toBe('INS')
    expect(screen.getByText('Just a comment')).toBeTruthy()
  })
})
