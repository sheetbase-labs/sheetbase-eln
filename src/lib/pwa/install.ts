import { useSyncExternalStore } from 'react'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

declare global {
  interface Navigator {
    standalone?: boolean
  }

  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent
  }
}

export type InstallOffer = 'none' | 'prompt' | 'ios'

export const INSTALL_SNOOZE_KEY = 'sheetbase.install.snoozedUntil'
export const INSTALL_SNOOZE_MS = 365 * 24 * 60 * 60 * 1000

export const INSTALL_SHOWING_KEY = 'sheetbase.install.showing'

export function isStandalone(win: Window = window): boolean {
  const nav = win.navigator

  return (
    nav.standalone === true ||
    win.matchMedia('(display-mode: standalone)').matches === true
  )
}

export function isIos(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true

  return platform === 'MacIntel' && maxTouchPoints > 1
}

export function isIosSafari(userAgent: string): boolean {
  return !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent)
}

export function installSnoozed(
  storage: Pick<Storage, 'getItem'> | null,
  now: number,
): boolean {
  try {
    const until = Number(storage?.getItem(INSTALL_SNOOZE_KEY) ?? 0)

    return Number.isFinite(until) && until > now
  } catch {
    return false
  }
}

export function snoozeInstall(
  storage: Pick<Storage, 'setItem'> | null,
  now: number,
): void {
  try {
    storage?.setItem(INSTALL_SNOOZE_KEY, String(now + INSTALL_SNOOZE_MS))
  } catch {
    /* private mode: the offer simply comes back next visit */
  }
}

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
let snoozedNow = false
let started = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installed = true
    emit()
  })
}

function localStore(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export function installShowingThisVisit(
  storage: Pick<Storage, 'getItem'> | null,
): boolean {
  try {
    return storage?.getItem(INSTALL_SHOWING_KEY) === '1'
  } catch {
    return false
  }
}

export function noteInstallOfferShown(
  local: Pick<Storage, 'getItem' | 'setItem'> | null,
  session: Pick<Storage, 'getItem' | 'setItem'> | null,
  now: number,
): void {
  if (installShowingThisVisit(session) || installSnoozed(local, now)) return
  snoozeInstall(local, now)

  try {
    session?.setItem(INSTALL_SHOWING_KEY, '1')
  } catch {
    /* private mode: the offer simply comes back next visit */
  }
}

function snapshot(): InstallOffer {
  if (typeof window === 'undefined' || installed || snoozedNow) return 'none'

  if (
    isStandalone() ||
    (installSnoozed(localStore(), Date.now()) &&
      !installShowingThisVisit(sessionStore()))
  )
    return 'none'

  if (deferred) return 'prompt'
  const nav = window.navigator

  if (
    isIos(nav.userAgent, nav.platform, nav.maxTouchPoints) &&
    isIosSafari(nav.userAgent)
  ) {
    return 'ios'
  }

  return 'none'
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useInstallOffer(): InstallOffer {
  return useSyncExternalStore(subscribe, snapshot, () => 'none' as const)
}

export async function promptInstall(): Promise<boolean> {
  const event = deferred

  if (!event) return false
  deferred = null
  emit()

  try {
    await event.prompt()
    const choice = await event.userChoice

    return choice.outcome === 'accepted'
  } catch {
    return false
  }
}

export function markInstallOfferShown(): void {
  noteInstallOfferShown(localStore(), sessionStore(), Date.now())
}

export function dismissInstallOffer(): void {
  snoozeInstall(localStore(), Date.now())

  try {
    sessionStore()?.removeItem(INSTALL_SHOWING_KEY)
  } catch {
    /* nothing kept, nothing to clear */
  }

  snoozedNow = true
  emit()
}
