import { z } from 'zod'

import { t } from '#/copy'

const ALERTED_KEY = 'sheetbase.stepTimers.alerted'
const MAX_REMEMBERED = 50

const ALERTED_IDS = z.array(z.string())

function readAlerted(): string[] {
  try {
    const parsed = ALERTED_IDS.safeParse(
      JSON.parse(localStorage.getItem(ALERTED_KEY) ?? '[]'),
    )

    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

export function claimAlert(timerId: string): boolean {
  const seen = readAlerted()

  if (seen.includes(timerId)) return false

  try {
    localStorage.setItem(
      ALERTED_KEY,
      JSON.stringify([...seen, timerId].slice(-MAX_REMEMBERED)),
    )
  } catch {
    // Storage unavailable (private window): the alert still fires, maybe twice.
  }

  return true
}

export function notificationPermission():
  NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined'
    ? 'unsupported'
    : Notification.permission
}

export async function prepareTimerAlerts(): Promise<void> {
  if (typeof window === 'undefined') return

  try {
    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'default'
    ) {
      await Notification.requestPermission()
    }

    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.register('/sw.js')
    }
  } catch {
    // The timer still counts down and shows on the page.
  }
}

async function showNotification(
  timerId: string,
  label: string,
  url: string,
): Promise<void> {
  if (notificationPermission() !== 'granted') return

  const options: NotificationOptions & { vibrate?: number[] } = {
    body: label,
    tag: `step-timer-${timerId}`,
    icon: '/icon-192.png',
    data: { url },
    vibrate: [300, 150, 300, 150, 300],
    requireInteraction: true,
  }

  const title = t('notebook.stepTimers.finishedTitle')

  try {
    const registration =
      'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistration()
        : undefined

    if (registration) {
      await registration.showNotification(title, options)

      return
    }

    new Notification(title, options)
  } catch {
    // Some browsers only allow the service worker route; nothing else to try.
  }
}

type AudioWindow = Window & {
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
}

function beep(): void {
  try {
    // SAFETY: these are optional reads of the global object; a browser without the prefixed constructor simply reads undefined.
    const audio = window as AudioWindow

    const Context = audio.AudioContext ?? audio.webkitAudioContext

    if (!Context) return
    const context = new Context()
    const start = context.currentTime

    for (let i = 0; i < 3; i += 1) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.frequency.value = 880
      gain.gain.setValueAtTime(0.0001, start + i * 0.4)
      gain.gain.exponentialRampToValueAtTime(0.25, start + i * 0.4 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.4 + 0.3)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start + i * 0.4)
      oscillator.stop(start + i * 0.4 + 0.32)
    }

    window.setTimeout(() => void context.close(), 1800)
  } catch {
    // A page that has not been touched yet may not be allowed to play sound.
  }
}

export async function alertTimerFinished(
  timerId: string,
  label: string,
  url: string,
): Promise<void> {
  try {
    // SAFETY: browsers that do not vibrate (desktop Firefox, for one) have no `vibrate` at all, so it is read as the optional method the feature test needs.
    const browser = navigator as { vibrate?: (pattern: number[]) => boolean }

    browser.vibrate?.([300, 150, 300, 150, 300])
  } catch {
    // Not every browser vibrates.
  }

  beep()
  await showNotification(timerId, label, url)
}
