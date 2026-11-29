import { useEffect, useMemo, useState } from 'react'
import { useAutoSave } from '#/components/settings/use-autosave'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { setDisplayClock } from '#/lib/display-clock'
import type { ClockFormat } from '#/lib/display-clock'
import { Field, Input } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
import { WORKSPACE_ROLE_LABELS } from '#/lib/workspace-admin'
import { toast } from '#/components/ui/sonner'
import { ProfilePhoto } from '#/components/settings/profile-photo'
import { ChangeEmailDialog } from '#/components/settings/change-email-dialog'
import { LeaveWorkspace } from '#/components/settings/leave-workspace'
import { SettingsSessions } from '#/components/settings/settings-sessions'
import { SettingsPasskeys } from '#/components/settings/settings-passkeys'
import { SettingsTwoFactor } from '#/components/settings/settings-two-factor'
import {
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'
import { updateProfileNameFn } from '#/components/settings/settings-profile-data'
import { useTheme } from '#/components/lib/theme'
import { createDataClient } from '#/lib/data-client'
import { isUsableTimeZone, setDisplayTimeZone } from '#/lib/display-time-zone'
import {
  fetchMyProfile,
  myProfileQueryKey,
  setUserAppearance,
  setUserDisplay,
  setUserProfileFields,
  setUserTimeZone,
} from '#/lib/user-preferences'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ThemePref } from '#/components/lib/theme'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

/** UI port (roadmap-4/ui-app3): your profile. The display name is saved through
 * Better Auth, or through the server when this deployment runs without sign-in.
 * The time zone is yours alone: every time the app shows, audit and signature
 * times included, is read on that clock (stored instants stay UTC). Initials
 * and job title are yours to edit; the username is set by an administrator. */
const roleLabels = new Map(Object.entries(WORKSPACE_ROLE_LABELS))

function roleLabel(role: string | undefined): string {
  return role ? (roleLabels.get(role) ?? role) : '—'
}

export const Route = createFileRoute('/settings/account/profile')({
  component: Profile,
})

const APPEARANCE: { value: ThemePref; label: string }[] = [
  { value: 'system', label: t('settings.profile.system') },
  { value: 'light', label: t('settings.profile.light') },
  { value: 'dark', label: t('settings.profile.dark') },
]

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?'
  )
}

const appearanceClient = createDataClient()

/** Every IANA zone the browser knows, for the time zone field's suggestions. */
function knownTimeZones(): string[] {
  const zones = Intl.supportedValuesOf('timeZone')

  return zones.includes('UTC') ? zones : ['UTC', ...zones]
}

interface ProfileValues {
  name: string
  timeZone: string
  initials: string
  jobTitle: string
}

/** Whether two sets of profile values mean the same thing once trimmed. A
 * blank time zone means "no change", as it does when saving. */
function sameProfile(a: ProfileValues, b: ProfileValues) {
  const zone = a.timeZone.trim()

  return (
    a.name.trim() === b.name.trim() &&
    (zone === '' || zone === b.timeZone.trim()) &&
    a.initials.trim() === b.initials.trim() &&
    a.jobTitle.trim() === b.jobTitle.trim()
  )
}

/** Saves the profile as it is edited, once the values are usable. */
function useProfileAutoSave({
  values,
  profile,
  savedName,
  savedTimeZone,
  save,
  restore,
}: {
  values: ProfileValues
  profile: Awaited<ReturnType<typeof fetchMyProfile>> | undefined
  savedName: string
  savedTimeZone: string
  save: () => Promise<void>
  restore: (value: ProfileValues) => void
}) {
  const { name, timeZone, initials, jobTitle } = values
  const zone = timeZone.trim()

  // The four fields are the identity of the draft.
  const draft = useMemo<ProfileValues>(
    () => ({ name, timeZone, initials, jobTitle }),
    [name, timeZone, initials, jobTitle],
  )

  useAutoSave({
    draft,
    saved: profile
      ? {
          name: savedName,
          timeZone: savedTimeZone,
          initials: profile.initials,
          jobTitle: profile.jobTitle,
        }
      : undefined,
    equal: sameProfile,
    valid:
      Boolean(name.trim()) &&
      !(zone && !isUsableTimeZone(zone)) &&
      initials.trim().length <= 4,
    save,
    restore,
    message: t('settings.profile.changesSavedToast'),
  })
}

function Profile() {
  const { context } = Route.useRouteContext()
  const user = context.user
  const [name, setName] = useState(user.name)
  const savedTimeZone = context.timeZone
  const [timeZone, setTimeZone] = useState(savedTimeZone)
  const [changingEmail, setChangingEmail] = useState(false)

  const profile = useQuery({
    queryKey: myProfileQueryKey,
    queryFn: () => fetchMyProfile(appearanceClient),
  })

  // Start from what is already known: with the profile cached from an earlier
  // visit, empty first values would read as an edit and autosave would try to
  // blank the saved initials and job title.
  const [initials, setInitials] = useState(profile.data?.initials ?? '')
  const [jobTitle, setJobTitle] = useState(profile.data?.jobTitle ?? '')
  useEffect(() => {
    if (profile.data) {
      setInitials(profile.data.initials)
      setJobTitle(profile.data.jobTitle)
    }
  }, [profile.data])

  useEffect(() => {
    setName(user.name)
  }, [user.name])
  useEffect(() => {
    setTimeZone(savedTimeZone)
  }, [savedTimeZone])

  const error = name.trim() ? undefined : 'Enter your full name.'
  const zone = timeZone.trim()

  const saveProfile = useSaveProfile({
    name,
    timeZone,
    initials,
    jobTitle,
    profile: profile.data,
  })

  useProfileAutoSave({
    values: { name, timeZone, initials, jobTitle },
    profile: profile.data,
    savedName: user.name,
    savedTimeZone,
    save: saveProfile.save,
    restore: (value) => {
      setName(value.name)
      setTimeZone(value.timeZone)
      setInitials(value.initials)
      setJobTitle(value.jobTitle)
    },
  })

  const initialsError =
    initials.trim().length > 4 ? 'Use up to four letters.' : undefined

  const timeZoneError =
    zone && !isUsableTimeZone(zone)
      ? 'Use a time zone name such as Europe/London or America/New_York.'
      : undefined

  return (
    <>
      <SettingsHeader title={t('settings.profile.profile')} />
      <SettingsBody>
        <Section
          title={t('settings.profile.details')}
          description={t('settings.profile.howAppearOthers')}
        >
          <div className="flex items-start gap-6 max-md:flex-col max-md:gap-4">
            <ProfilePhoto
              userId={user.id}
              name={name}
              initials={initials.trim().toUpperCase() || initialsOf(name)}
            />
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field label={t('settings.profile.fullName')} error={error}>
                <Input
                  value={name}
                  aria-invalid={Boolean(error) || undefined}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field
                label={t('settings.profile.initials')}
                error={initialsError}
              >
                <Input
                  value={initials}
                  maxLength={6}
                  aria-invalid={Boolean(initialsError) || undefined}
                  onChange={(e) => setInitials(e.target.value)}
                />
              </Field>
              <Field label={t('settings.profile.jobTitle')}>
                <Input
                  value={jobTitle}
                  placeholder={t(
                    'settings.profile.researchScientistPlaceholder',
                  )}
                  onChange={(e) => setJobTitle(e.target.value)}
                />
              </Field>
              <Field label={t('settings.profile.username')}>
                <p className="text-body">
                  {context.workspace?.username ?? '—'}
                </p>
              </Field>
              <Field
                label={t('settings.profile.timeZone')}
                error={timeZoneError}
              >
                <Input
                  value={timeZone}
                  list="profile-time-zones"
                  placeholder={t('settings.profile.europeLondonPlaceholder')}
                  aria-invalid={Boolean(timeZoneError) || undefined}
                  onChange={(e) => setTimeZone(e.target.value)}
                />
                <datalist id="profile-time-zones">
                  {knownTimeZones().map((zoneName) => (
                    <option key={zoneName} value={zoneName} />
                  ))}
                </datalist>
              </Field>
              <Field label={t('settings.profile.email')}>
                <div className="relative">
                  <Input
                    value={user.email}
                    title={user.email}
                    readOnly
                    className="bg-surface-muted pr-[72px] text-fg-muted"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    className="absolute right-0.5 top-0.5"
                    onClick={(event) => {
                      event.preventDefault()
                      setChangingEmail(true)
                    }}
                  >
                    {t('account.email.change')}
                  </Button>
                </div>
              </Field>
              <Field label={t('settings.profile.role')}>
                <p className="text-body">
                  {roleLabel(context.workspace?.role)}
                </p>
              </Field>
            </div>
          </div>
        </Section>

        <DisplayPreferences />
        {changingEmail ? (
          <ChangeEmailDialog
            current={user.email}
            onClose={() => setChangingEmail(false)}
          />
        ) : null}

        <SettingsPasskeys />

        <SettingsTwoFactor />

        <SettingsSessions />

        {context.workspace ? (
          <LeaveWorkspace
            workspaceId={context.workspace.id}
            workspaceName={context.workspace.name}
            otherWorkspaces={
              context.workspaces.filter(
                (w) => w.id !== context.workspace?.id && !w.suspended,
              ).length
            }
          />
        ) : null}
      </SettingsBody>
    </>
  )
}

function useSaveProfile({
  name,
  timeZone,
  initials,
  jobTitle,
  profile,
}: {
  name: string
  timeZone: string
  initials: string
  jobTitle: string
  profile: Awaited<ReturnType<typeof fetchMyProfile>> | undefined
}) {
  const { context } = Route.useRouteContext()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const zone = timeZone.trim()

  /** Saves the form; rejects with the reason when something was refused. */
  async function save(): Promise<void> {
    setBusy(true)

    try {
      await updateProfileNameFn({ data: { name: name.trim() } })

      if (zone && zone !== context.timeZone) {
        await setUserTimeZone(appearanceClient, zone)
        setDisplayTimeZone(zone)
      }

      if (
        profile &&
        (initials.trim() !== profile.initials ||
          jobTitle.trim() !== profile.jobTitle)
      ) {
        await setUserProfileFields(appearanceClient, {
          initials: initials.trim().toUpperCase(),
          jobTitle: jobTitle.trim(),
        })
        await queryClient.invalidateQueries({ queryKey: myProfileQueryKey })
      }

      // The shell and this form both read the name from the resolved
      // route context, so re-resolve it rather than report a save the
      // rest of the app has not seen.
      await router.invalidate()
    } finally {
      setBusy(false)
    }
  }

  return { busy, save }
}

function DisplayPreferences() {
  const { context } = Route.useRouteContext()
  const router = useRouter()
  const theme = useTheme()
  const clock = context.clock ?? '24h'

  // The local choice applies immediately (this browser's cookie), so a failed
  // account write must be stated rather than swallowed: the preference then
  // does not follow the user to another browser.
  const chooseAppearance = (value: ThemePref) => {
    theme.setPref(value)
    void setUserAppearance(appearanceClient, value).catch((error: Error) => {
      toast(t('settings.profile.appearanceSavedAccountToast'), {
        description: t('settings.profile.appliesInBrowserOnly', {
          reason:
            error instanceof Error
              ? error.message
              : t('settings.profile.databaseRefused'),
        }),
      })
    })
  }

  // The clock and the layout bar apply as soon as they are chosen, like the
  // appearance above, and follow the person to every browser.
  const chooseDisplay = (display: {
    clock?: ClockFormat
    alwaysShowLayout?: boolean
  }) => {
    if (display.clock) setDisplayClock(display.clock)
    void setUserDisplay(appearanceClient, display)
      .then(() => router.invalidate())
      .catch((failure: Error) =>
        toast(t('settings.profile.displaySavedFailed'), {
          description:
            failure instanceof Error
              ? failure.message
              : t('settings.profile.tryAgain'),
        }),
      )
  }

  return (
    <>
      <Section title={t('settings.profile.appearance')}>
        <div className="flex flex-wrap items-center gap-3.5">
          <div
            role="radiogroup"
            aria-label={t('settings.profile.appearance')}
            className="inline-flex rounded-md border border-border p-0.5"
          >
            {APPEARANCE.map((option) => {
              const on = theme.pref === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => chooseAppearance(option.value)}
                  className={cn(
                    'h-6 cursor-pointer rounded-sm border-0 bg-transparent px-2.5 text-label text-fg',
                    on && 'bg-nav-selected font-medium',
                  )}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </div>
      </Section>

      <Section title={t('settings.profile.display')}>
        <div className="flex flex-col gap-3.5">
          <Field label={t('settings.profile.clock')}>
            <div
              role="radiogroup"
              aria-label={t('settings.profile.clock')}
              className="inline-flex w-fit rounded-md border border-border p-0.5"
            >
              {(
                [
                  ['24h', t('settings.profile.clock24')],
                  ['12h', t('settings.profile.clock12')],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={clock === value}
                  onClick={() => chooseDisplay({ clock: value })}
                  className={cn(
                    'h-6 cursor-pointer rounded-sm border-0 bg-transparent px-2.5 text-label text-fg',
                    clock === value && 'bg-nav-selected font-medium',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <label className="flex items-start gap-2 text-body">
            <Checkbox
              className="mt-0.5"
              checked={context.alwaysShowLayout === true}
              onCheckedChange={(checked) =>
                chooseDisplay({ alwaysShowLayout: checked === true })
              }
            />
            <span className="flex flex-col">
              {t('settings.profile.alwaysShowLayout')}
              <span className="text-label text-fg-muted">
                {t('settings.profile.alwaysShowLayoutHint')}
              </span>
            </span>
          </label>
        </div>
      </Section>
    </>
  )
}
