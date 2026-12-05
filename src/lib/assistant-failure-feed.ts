import { useEffect } from 'react'

import { isStaleChunkReason } from './stale-chunk'

export interface ActionFailure {
  id: string

  title: string

  reason: string
}

type Listener = (failure: ActionFailure) => void

const listeners = new Set<Listener>()
const reported = new Set<string>()

export function reportActionFailure(failure: ActionFailure): void {
  if (isStaleChunkReason(failure.reason)) return

  if (reported.has(failure.id)) return

  reported.add(failure.id)

  for (const listener of listeners) listener(failure)
}

export function onActionFailure(listener: Listener): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function failureMessage(failure: ActionFailure): string {
  return `The card "${failure.title}" failed. ${failure.reason} Explain what went wrong in one plain sentence, then fix it yourself and offer a corrected card (for example under another name, or as an update to the one that already exists). Do not ask me to re-explain.`
}

export function useFailureFeed(send: (text: string) => void): void {
  useEffect(
    () => onActionFailure((failure) => send(failureMessage(failure))),
    [send],
  )
}
