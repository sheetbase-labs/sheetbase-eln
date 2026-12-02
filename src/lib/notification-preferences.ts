/**
 * WORK-03.1 — notification preferences data layer.
 *
 * Reads the caller's own notification preferences and timing (RLS: own rows)
 * and writes them through the SECURITY DEFINER RPCs, so the user always comes
 * from the request claims.
 */
import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'

/**
 * Every event a person can mute or email, in the order the settings table shows
 * them. The Inbox, the bell, email and the digest all read this one list; the
 * database holds the same keys (api.notification_events) so muting reaches the
 * Inbox and email, and a test keeps the two equal.
 *
 * `source` says where the event comes from: a 'notification' is written when
 * it happens (email and the digest follow it), an 'inbox' event only exists as
 * an Inbox item, which email picks up on a sweep and the digest does not cover.
 */
export interface NotificationEventDef {
  key: string
  label: string
  group: string
  source: 'notification' | 'inbox'
  /** Email is on unless the person turns it off. */
  defaultEmail: boolean
  /** An alert on the person's phone, once they've turned phone alerts on. */
  defaultPush: boolean
}

const GROUP_REVIEWS = 'Reviews and signatures'
const GROUP_DATA = 'Data and runs'
const GROUP_LAB = 'Samples, materials and instruments'
const GROUP_PROTOCOLS = 'Protocols'
const GROUP_PEOPLE = 'Access and people'
const GROUP_OTHER = 'Comments and agents'

export const NOTIFICATION_EVENTS = [
  {
    key: 'review_requested',
    label: 'Review requested from you',
    group: GROUP_REVIEWS,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'review_returned_or_signed',
    label: 'A review you requested is returned or signed',
    group: GROUP_REVIEWS,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'signature_requested',
    label: 'Signature requested (witness, approval)',
    group: GROUP_REVIEWS,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'approval_requested',
    label: 'Approval requested from you',
    group: GROUP_REVIEWS,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'verification_requested',
    label: 'Someone needs their identity verified before signing',
    group: GROUP_REVIEWS,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'verification_granted',
    label: 'Your identity is verified',
    group: GROUP_REVIEWS,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'validation_error',
    label: 'Validation error in your data',
    group: GROUP_DATA,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'cell_conflict',
    label: 'A cell was changed in two places',
    group: GROUP_DATA,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'run_failed',
    label: 'An instrument run fails',
    group: GROUP_DATA,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'run_waiting',
    label: 'A run is waiting for you',
    group: GROUP_DATA,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'part_reminder',
    label: 'A part of an experiment is due today',
    group: GROUP_DATA,
    source: 'notification',
    defaultEmail: false,
    defaultPush: true,
  },
  {
    key: 'part_signoff_request',
    label: 'Someone asks you to sign or countersign a part',
    group: GROUP_DATA,
    source: 'notification',
    defaultEmail: false,
    defaultPush: true,
  },
  {
    key: 'instrument_booking',
    label: 'Instrument booking confirmed or changed',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'booking_reminder',
    label: 'An instrument booking of yours is about to start',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: false,
    defaultPush: true,
  },
  {
    key: 'instrument_service',
    label: 'An instrument you have booked goes out of service or comes back',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'storage_alarm',
    label:
      'A freezer or room goes outside its temperature limits (storage managers)',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'calibration_overdue',
    label: 'An instrument is overdue for calibration',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'qualification_requested',
    label: 'Someone asks to be qualified on an instrument',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'qualification_granted',
    label: 'You are qualified on an instrument',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'material_expiring',
    label: 'Material lot expiring in 7 days',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'shipment_incoming',
    label: 'A shipment you set up is on its way',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'request',
    label: 'A request is made to you, or someone decides yours',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'reagent_order',
    label: 'A reagent reorder is requested, placed, received or cancelled',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'sample_awaiting_release',
    label: 'A sample is awaiting release',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'sample_hold_exceeded',
    label: 'A sample is held too long',
    group: GROUP_LAB,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'qc_violation',
    label: 'A quality control series goes out of range',
    group: GROUP_LAB,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'backup_alert',
    label: 'A backup fails or runs late',
    group: GROUP_PEOPLE,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'protocol_new_version',
    label: 'Protocol you use has a new version',
    group: GROUP_PROTOCOLS,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'protocol_training_required',
    label: 'A protocol needs you to read and acknowledge it',
    group: GROUP_PROTOCOLS,
    source: 'notification',
    defaultEmail: true,
    defaultPush: false,
  },
  {
    key: 'step_timer',
    label: 'A protocol step timer ends',
    group: GROUP_PROTOCOLS,
    source: 'notification',
    defaultEmail: false,
    defaultPush: true,
  },
  {
    key: 'access_requested',
    label: 'Someone requests access',
    group: GROUP_PEOPLE,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'access_decided',
    label: 'Your access request is decided',
    group: GROUP_PEOPLE,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'invitation_accepted',
    label: 'An invitation you sent is accepted',
    group: GROUP_PEOPLE,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'comment_or_mention',
    label: 'Comment or mention on your records',
    group: GROUP_OTHER,
    source: 'notification',
    defaultEmail: true,
    defaultPush: true,
  },
  {
    key: 'agent_proposal',
    label: 'An agent proposes a change for you to approve',
    group: GROUP_OTHER,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'agent_action_request',
    label: 'An agent asks to take an action in the lab',
    group: GROUP_OTHER,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'watcher_finding',
    label: 'A lab watcher found something',
    group: GROUP_OTHER,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'pipeline_item',
    label: 'A pipeline left you something to do',
    group: GROUP_OTHER,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
  {
    key: 'plugin_note',
    label: 'A plugin left you a note',
    group: GROUP_OTHER,
    source: 'inbox',
    defaultEmail: false,
    defaultPush: false,
  },
] as const satisfies readonly NotificationEventDef[]

export type NotificationEventType = (typeof NOTIFICATION_EVENTS)[number]['key']

export const NOTIFICATION_EVENT_TYPES: readonly NotificationEventType[] =
  NOTIFICATION_EVENTS.map((event) => event.key)

const eventLabels = new Map<NotificationEventType, string>()

for (const event of NOTIFICATION_EVENTS) eventLabels.set(event.key, event.label)

export const NOTIFICATION_EVENT_LABELS: Record<NotificationEventType, string> =
  // SAFETY: NOTIFICATION_EVENTS declares one entry per NotificationEventType, so
  // the map holds every key of the union once.
  Object.fromEntries(eventLabels) as Record<NotificationEventType, string>

const eventDefinition = (
  eventType: NotificationEventType,
): NotificationEventDef =>
  NOTIFICATION_EVENTS.find((event) => event.key === eventType)!

export interface NotificationPreference {
  eventType: NotificationEventType
  inApp: boolean
  email: boolean
  digest: boolean
  push: boolean
}

interface NotificationPreferenceWire {
  event_type: string
  in_app: boolean
  email: boolean
  digest: boolean
  push: boolean | null
}

export interface NotificationTiming {
  quietHoursStart: string | null
  quietHoursEnd: string | null
  digestTime: string | null
}

interface UserPreferencesWire {
  quiet_hours_start: string | null
  quiet_hours_end: string | null
  digest_time: string | null
}

export const notificationPreferencesQueryKeys = {
  preferences: () => ['notification-preferences'] as const,
  timing: () => ['notification-timing'] as const,
}

const isEventType = (value: string): value is NotificationEventType =>
  NOTIFICATION_EVENT_TYPES.some((eventType) => eventType === value)

/** The default when a user has no saved row: in-app on, email as the event says. */
export function defaultPreference(
  eventType: NotificationEventType,
): NotificationPreference {
  return {
    eventType,
    inApp: true,
    email: eventDefinition(eventType).defaultEmail,
    digest: false,
    push: eventDefinition(eventType).defaultPush,
  }
}

export function defaultPreferences(): NotificationPreference[] {
  return NOTIFICATION_EVENT_TYPES.map(defaultPreference)
}

export async function fetchNotificationPreferences(
  client: DataClient = notebookDataClient,
): Promise<NotificationPreference[]> {
  const rows = await client.list<NotificationPreferenceWire>(
    'notification_preferences',
    '?select=event_type,in_app,email,digest,push',
  )

  const saved = new Map<NotificationEventType, NotificationPreference>()

  for (const row of rows) {
    // A row for an event this build does not know is not this build's to show.
    if (!isEventType(row.event_type)) continue

    const eventType = row.event_type

    saved.set(eventType, {
      eventType,
      inApp: row.in_app,
      email: row.email,
      digest: row.digest,
      push: row.push ?? eventDefinition(eventType).defaultPush,
    })
  }

  return NOTIFICATION_EVENT_TYPES.map(
    (eventType) => saved.get(eventType) ?? defaultPreference(eventType),
  )
}

export async function fetchNotificationTiming(
  client: DataClient = notebookDataClient,
): Promise<NotificationTiming> {
  const rows = await client.list<UserPreferencesWire>(
    'user_preferences',
    '?select=quiet_hours_start,quiet_hours_end,digest_time&limit=1',
  )

  return {
    quietHoursStart: rows[0]?.quiet_hours_start ?? null,
    quietHoursEnd: rows[0]?.quiet_hours_end ?? null,
    digestTime: rows[0]?.digest_time ?? null,
  }
}

export async function saveNotificationPreference(
  preference: NotificationPreference,
  client: DataClient = notebookDataClient,
): Promise<void> {
  await client.rpc('save_notification_preference', {
    p_event_type: preference.eventType,
    p_in_app: preference.inApp,
    p_email: preference.email,
    p_digest: preference.digest,
    p_push: preference.push,
  })
}

export async function saveNotificationTiming(
  timing: NotificationTiming,
  client: DataClient = notebookDataClient,
): Promise<void> {
  await client.rpc('set_notification_timing', {
    p_quiet_start: timing.quietHoursStart,
    p_quiet_end: timing.quietHoursEnd,
    p_digest_time: timing.digestTime,
  })
}
