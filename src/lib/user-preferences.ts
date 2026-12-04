import type { DataClient } from './data-client'

export type Appearance = 'system' | 'light' | 'dark'

export interface UserPreferences {
  appearance: Appearance
  navCollapsed: boolean

  navFolded: string[]
}

export const userPreferencesQueryKeys = {
  all: ['user-preferences'] as const,
}

function toAppearance(value: string): Appearance {
  return value === 'light' || value === 'dark' ? value : 'system'
}

let inflight: Promise<UserPreferences | null> | null = null

export function fetchUserPreferences(
  client: DataClient,
): Promise<UserPreferences | null> {
  inflight ??= readUserPreferences(client).finally(() => {
    inflight = null
  })

  return inflight
}

async function readUserPreferences(
  client: DataClient,
): Promise<UserPreferences | null> {
  const rows = await client.list<{
    appearance: string
    nav_collapsed: boolean
    nav_folded: string[] | null
  }>('user_preferences', '?limit=1&select=appearance,nav_collapsed,nav_folded')

  const row = rows[0]

  if (rows.length === 0) return null

  return {
    appearance: toAppearance(row.appearance),
    navCollapsed: row.nav_collapsed,
    navFolded: row.nav_folded ?? [],
  }
}

export async function setUserPreference(
  client: DataClient,
  preferences: Pick<UserPreferences, 'appearance' | 'navCollapsed'>,
): Promise<void> {
  await client.rpc('set_user_preference', {
    p_appearance: preferences.appearance,
    p_nav_collapsed: preferences.navCollapsed,
  })
}

export async function setNavFolded(
  client: DataClient,
  groups: readonly string[],
): Promise<void> {
  await client.rpc('set_nav_folded', { p_groups: [...groups] })
}

export async function setUserAppearance(
  client: DataClient,
  appearance: Appearance,
): Promise<void> {
  await client.rpc('set_user_appearance', { p_appearance: appearance })
}

export async function setActiveWorkspace(
  client: DataClient,
  workspaceId: string,
): Promise<void> {
  await client.rpc('set_active_workspace', { p_workspace_id: workspaceId })
}

export async function setUserTimeZone(
  client: DataClient,
  timeZone: string,
): Promise<void> {
  await client.rpc('set_user_profile', { p_timezone: timeZone })
}

export async function setUserDisplay(
  client: DataClient,
  display: { clock?: '12h' | '24h'; alwaysShowLayout?: boolean },
): Promise<void> {
  await client.rpc('set_display_preferences', {
    p_clock: display.clock ?? null,
    p_always_show_layout: display.alwaysShowLayout ?? null,
  })
}

export interface MyProfile {
  initials: string
  jobTitle: string
}

export const myProfileQueryKey = ['my-profile'] as const

export async function fetchMyProfile(client: DataClient): Promise<MyProfile> {
  const rows = await client.list<{
    initials: string | null
    job_title: string | null
  }>('rpc/my_profile')

  const row = rows.at(0)

  return { initials: row?.initials ?? '', jobTitle: row?.job_title ?? '' }
}

export async function setUserProfileFields(
  client: DataClient,
  fields: { initials?: string; jobTitle?: string },
): Promise<void> {
  await client.rpc('set_user_profile', {
    p_initials: fields.initials ?? null,
    p_job_title: fields.jobTitle ?? null,
  })
}
