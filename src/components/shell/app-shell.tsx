import { BrandMark } from '#/components/ui/brand-mark'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { usePlatform } from '#/lib/use-platform'
import { formatShortcut } from '#/lib/shortcuts'
import {
  Link,
  useNavigate,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import { Avatar } from '#/components/ui/avatar'
import { Sheet, SheetContent } from '#/components/ui/sheet'
import { Kbd } from '#/components/ui/kbd'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '#/components/ui/popover'
import { useTheme } from '#/components/lib/theme'
import {
  retainDraftsOnSignOut,
  webSignOutRetentionStorage,
} from '#/lib/offline/retention'
import {
  createIndexedDbStorage,
  createOfflineEditStore,
} from '#/lib/offline/store'
import { clearOfflinePages } from '#/lib/offline/service-worker'
import { BackgroundWork } from '#/components/background-tasks/background-work'
import { ProgressRing } from '#/components/ui/progress-ring'
import { isMoveBusy } from '#/lib/move-in/client'
import { isOpen as isTaskOpen } from '#/lib/background-tasks/client'
import { useBackgroundTasks } from '#/lib/background-tasks/use-background-tasks'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  fetchMyProfile,
  fetchUserPreferences,
  myProfileQueryKey,
  setActiveWorkspace,
  setUserAppearance,
  setNavFolded,
  setUserPreference,
} from '#/lib/user-preferences'
import { createGlobalShortcuts } from '#/lib/global-shortcuts'
import type { GlobalShortcutDestination } from '#/lib/global-shortcuts'
import { OPEN_SHORTCUTS_EVENT } from '#/lib/shortcuts-dialog'
import { PageAiWorkspaceProvider, usePageAi } from '#/lib/use-page-ai'
import { ShortcutProvider } from '#/components/shortcuts/shortcut-provider'
import type { ThemePref } from '#/components/lib/theme'
import { cn } from '#/lib/utils'
import type { Notification, NotificationTarget } from '#/components/types'
import type { ShellCounts } from '#/lib/shell-counts.server'
import { markNotificationsRead } from '#/lib/notifications-data'
import { createMenuSearch } from './create-context'
import {
  PageCreateProvider,
  useHasPageCreate,
  useRunPageCreate,
  useSettingsAddLabel,
} from './page-create'
import { useWorkspaceRecordModel } from '#/components/models/models-data'
import {
  fetchRecord,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { fetchIncidentModels, qualityKeys } from '#/lib/result-quality'
import { primaryCreate } from './primary-create'
import type { OpenRecord, PrimaryCreate } from './primary-create'
import { ShellFoldContext } from './shell-fold'
import { pluginIcon } from '#/components/extensions/plugin-icon'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import { isHomePage, navGroups, primaryNav, visibleNavGroups } from './nav'
import type { NavGroup, NavItem } from './nav'
import { filterNavForRole } from '#/lib/nav-visibility'
import { settingsHomePath } from '#/components/settings/settings-nav'
import type { SettingsAccessMap } from '#/lib/settings-access'
import { Tooltip } from '#/components/ui/tooltip'
import {
  LazySearchPalette,
  LazyShortcutsDialog,
} from '#/components/shell/lazy-overlays'
import { ContextHelp } from '#/components/help/context-help'
import { useEdgeSwipeOpen, useSwipeToClose } from '#/lib/pwa/edge-swipe'
import { InstallPrompt } from '#/components/pwa/install-prompt'
import { AssistantPanel } from '#/components/assist/assistant-panel'
import { authClient } from '#/lib/auth-client'
import { Notice } from '#/components/ui/alert'
import { listDemoPersonasFn } from '#/lib/demo-persona-data'
import { writeViewAsCookie } from '#/lib/demo-persona'
import { WORKSPACE_ROLE_LABELS } from '#/lib/workspace-admin'
import { useBuiltInPlugins } from '#/lib/extensions/use-built-in-plugins'
import { useWorkspaceUnits } from '#/lib/workspace-units'
import {
  openAnchorBesideOnAlt,
  requestWorkspaceLeave,
} from '#/components/workspace/workspace-navigation'
import {
  applyAppBadge,
  disablePush,
  syncPushSubscription,
} from '#/lib/push-client'
import { t } from '#/copy'

const SIDEBAR_COLLAPSE_KEY = 'sheetbase-sidebar-collapsed'
const SIDEBAR_FOLDED_KEY = 'sheetbase-sidebar-folded'

const foldedGroupsSchema = z.array(z.string())

function roleLabel(role: string): string {
  const labels = new Map(Object.entries(WORKSPACE_ROLE_LABELS))

  return labels.get(role) ?? role
}

function readFolded(): string[] {
  try {
    const raw = localStorage.getItem(SIDEBAR_FOLDED_KEY)
    const parsed = foldedGroupsSchema.safeParse(raw ? JSON.parse(raw) : [])

    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

function writeFolded(groups: readonly string[]) {
  try {
    localStorage.setItem(SIDEBAR_FOLDED_KEY, JSON.stringify(groups))
  } catch {
    /* private mode / disabled storage */
  }
}

const G_DESTINATIONS: GlobalShortcutDestination[] = [
  { key: 'h', to: '/', label: t('settings.shell.appShell.home') },
  { key: 'i', to: '/inbox', label: t('settings.shell.appShell.inbox') },
  {
    key: 'e',
    to: '/experiments',
    label: t('settings.shell.appShell.experiments'),
  },
  { key: 'p', to: '/projects', label: t('settings.shell.appShell.projects') },
  { key: 'a', to: '/samples', label: t('settings.shell.appShell.samples') },
  { key: 'd', to: '/datasets', label: t('settings.shell.appShell.datasets') },
]

type ShellData = {
  me: {
    id: string
    name: string
    initials: string
    role: string
    settingsAccess?: SettingsAccessMap

    authFree?: boolean
  }
  notifications: Notification[]

  pinned: { kind: string; id: string; name: string; page: string; to: string }[]

  hiddenPages?: string[]

  counts?: ShellCounts

  workspace?: { id: string; name: string } | null
  workspaces?: { id: string; name: string }[]
}

export function AppShell({
  data,
  banner,
  workspaceMenuExtra,
  children,
  client: clientProp,
  signOutRequest = () => authClient.signOut(),
}: {
  data: ShellData

  banner?: React.ReactNode

  workspaceMenuExtra?: React.ReactNode
  children: React.ReactNode
  client?: DataClient
  signOutRequest?: () => Promise<{
    data?: { success?: boolean } | null
    error?: { message?: string } | null
  }>
}) {
  const client = useMemo(() => clientProp ?? createDataClient(), [clientProp])
  const navigate = useNavigate()
  const router = useRouter()
  const theme = useTheme()

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  const [search, setSearch] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)

  const [foldRequests, setFoldRequests] = useState(0)

  const requestFold = useCallback(
    (fold: boolean) =>
      setFoldRequests((count) => Math.max(0, count + (fold ? 1 : -1))),
    [],
  )

  const [navOpen, setNavOpen] = useState(false)

  const collapseTouched = useRef(false)
  const saving = useRef<Promise<unknown> | null>(null)

  const [readNotifications, setReadNotifications] = useState<
    ReadonlySet<string>
  >(() => new Set())

  useBuiltInPlugins(data.workspace?.id ?? null, data.me.role)
  useWorkspaceUnits(client, data.workspace?.id ?? null)

  const role = data.me.role
  const settingsTo = settingsHomePath(role, data.me.settingsAccess)
  const primaryItems = useMemo(() => filterNavForRole(primaryNav, role), [role])
  const hiddenPages = data.hiddenPages
  const pluginPages = usePluginPoints().pages

  const groups = useMemo(() => {
    const shown = visibleNavGroups(
      navGroups.map((g) => ({
        ...g,
        items: filterNavForRole(g.items, role),
      })),
      hiddenPages ?? [],
    )

    if (pluginPages.length === 0) return shown

    return [
      ...shown,
      {
        key: 'plugins' as const,
        label: t('settings.shell.nav.groups.plugins'),
        items: pluginPages.map<NavItem>((page) => ({
          key: `plugin-${page.extensionKey}-${page.id}`,
          label: page.declaration.title,
          icon: pluginIcon(page.declaration.icon),
          link: {
            to: '/plugins/$key/$id',
            params: { key: page.extensionKey, id: page.id },
          },
        })),
      },
    ]
  }, [role, hiddenPages, pluginPages])

  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const foldTouched = useRef(false)

  const toggleFold = useCallback(
    (group: string) => {
      foldTouched.current = true
      const next = new Set(folded)

      if (next.has(group)) next.delete(group)
      else next.add(group)
      const list = [...next].sort()
      setFolded(next)
      writeFolded(list)
      void setNavFolded(client, list).catch(() => undefined)
    },
    [client, folded],
  )

  const openNav = useCallback(() => setNavOpen(true), [])
  useEdgeSwipeOpen(openNav)
  const drawerSwipe = useSwipeToClose(() => setNavOpen(false))

  useEffect(() => {
    setNavOpen(false)
  }, [pathname])

  useEffect(() => {
    let saved = false

    try {
      saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1'
    } catch {
      /* private mode / disabled storage */
    }

    setCollapsed(saved)
    setFolded(new Set(readFolded()))
    let cancelled = false
    void fetchUserPreferences(client)
      .then((preferences) => {
        if (cancelled || !preferences) return

        if (!foldTouched.current) {
          const stored = preferences.navFolded
          setFolded(new Set(stored))
          writeFolded(stored)
        }

        if (collapseTouched.current) return
        setCollapsed(preferences.navCollapsed)

        try {
          localStorage.setItem(
            SIDEBAR_COLLAPSE_KEY,
            preferences.navCollapsed ? '1' : '0',
          )
        } catch {
          /* ignore */
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [client])

  const toggleCollapsed = useCallback(() => {
    collapseTouched.current = true
    const next = !collapsed
    setCollapsed(next)

    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0')
    } catch {
      /* ignore */
    }

    // One save at a time, in the order of the clicks: two quick toggles sent
    // together can arrive the wrong way round and leave the sidebar saved in
    // the state the person last moved it out of.
    saving.current = (saving.current ?? Promise.resolve())
      .then(() =>
        setUserPreference(client, {
          appearance: theme.pref,
          navCollapsed: next,
        }),
      )
      .catch(() => undefined)
  }, [client, collapsed, theme.pref])

  const switchWorkspace = useCallback(
    async (workspaceId: string) => {
      if (!(await requestWorkspaceLeave()))
        throw new Error(t('settings.shell.appShell.savePendingEdits'))
      await setActiveWorkspace(client, workspaceId)
      clearOfflinePages()
      await router.options.context.queryClient.cancelQueries()
      router.options.context.queryClient.clear()

      await router.navigate({ to: '/', ignoreBlocker: true })
      await router.invalidate()
    },
    [client, router],
  )

  const markNotifications = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return
      await markNotificationsRead(client, ids)
      setReadNotifications((current) => new Set([...current, ...ids]))
      await router.invalidate()
    },
    [client, router],
  )

  const unreadIds = useMemo(
    () =>
      new Set(
        data.notifications
          .filter((n) => n.unread && !readNotifications.has(n.id))
          .map((n) => n.id),
      ),
    [data.notifications, readNotifications],
  )

  useInstalledAppSignals(unreadIds.size)

  const globalShortcuts = useMemo(
    () =>
      createGlobalShortcuts({
        openPalette: () => setSearch(true),
        openHelp: () => setHelpOpen(true),
        openCreate: () => setCreateOpen(true),
        toggleRail: toggleCollapsed,
        // SAFETY: the shell's shortcut destinations are the route paths it

        navigate: (to) => void navigate({ to: to as never }),
        destinations: G_DESTINATIONS,
      }),
    [navigate, toggleCollapsed],
  )

  useEffect(() => {
    const onOpen = () => setHelpOpen(true)
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpen)

    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpen)
  }, [])

  return (
    <PageAiWorkspaceProvider value={data.workspace?.id ?? null}>
      <ShellFoldContext.Provider value={requestFold}>
        <PageCreateProvider>
          <ShortcutProvider definitions={globalShortcuts}>
            <div className="print-shell flex h-[calc(100dvh-var(--session-banner-h,0px))] mt-[var(--session-banner-h,0px)] flex-col">
              <a
                href="#main"
                className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
              >
                {t('settings.shell.appShell.skipContent')}
              </a>
              <TopBar
                data={data}
                unreadIds={unreadIds}
                onMarkNotificationsRead={markNotifications}
                onSearch={() => setSearch(true)}
                createOpen={createOpen}
                onCreateOpenChange={setCreateOpen}
                navCollapsed={collapsed}
                onToggleNav={toggleCollapsed}
                onOpenNav={() => setNavOpen(true)}
                client={client}
                signOutRequest={signOutRequest}
              />
              {banner}
              {isHomePage(pathname) ? <InstallPrompt /> : null}
              <ShellNavigation
                data={data}
                navOpen={navOpen}
                onNavOpenChange={setNavOpen}
                drawerSwipe={drawerSwipe}
                collapsed={collapsed || foldRequests > 0}
                primaryItems={primaryItems}
                groups={groups}
                folded={folded}
                onToggleFold={toggleFold}
                settingsTo={settingsTo}
                onSwitchWorkspace={switchWorkspace}
                workspaceMenuExtra={workspaceMenuExtra}
              >
                {children}
              </ShellNavigation>
              <LazySearchPalette
                open={search}
                onOpenChange={setSearch}
                role={data.me.role}
                pathname={pathname}
              />
              <LazyShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
              <AssistantPanel
                workspaceId={data.workspace?.id ?? null}
                role={data.me.role}
              />
            </div>
          </ShortcutProvider>
        </PageCreateProvider>
      </ShellFoldContext.Provider>
    </PageAiWorkspaceProvider>
  )
}

function useInstalledAppSignals(unreadCount: number) {
  useEffect(() => {
    applyAppBadge(unreadCount)
  }, [unreadCount])

  useEffect(() => {
    void syncPushSubscription()
  }, [])
}

function ShellNavigation({
  data,
  navOpen,
  onNavOpenChange,
  drawerSwipe,
  collapsed,
  primaryItems,
  groups,
  folded,
  onToggleFold,
  settingsTo,
  onSwitchWorkspace,
  workspaceMenuExtra,
  children,
}: {
  data: ShellData
  navOpen: boolean
  onNavOpenChange: (open: boolean) => void
  drawerSwipe: ReturnType<typeof useSwipeToClose>
  collapsed: boolean
  primaryItems: NavItem[]
  groups: NavGroup[]

  folded: ReadonlySet<string>
  onToggleFold: (group: string) => void
  settingsTo: string
  onSwitchWorkspace: (workspaceId: string) => Promise<void>
  workspaceMenuExtra?: React.ReactNode
  children: React.ReactNode
}) {
  const switcher = (compact: boolean) => (
    <WorkspaceSwitcher
      workspace={data.workspace ?? null}
      workspaces={data.workspaces ?? []}
      onSwitch={onSwitchWorkspace}
      extra={workspaceMenuExtra}
      compact={compact}
    />
  )

  return (
    <>
      <Sheet open={navOpen} onOpenChange={onNavOpenChange}>
        <SheetContent
          side="left"
          title={
            <span className="inline-flex items-center gap-2">
              <BrandMark size={22} />
              {t('settings.shell.appShell.sheetbase')}
            </span>
          }
          className="md:hidden"
          {...drawerSwipe}
        >
          <SideNav
            pinned={data.pinned}
            counts={data.counts}
            primaryItems={primaryItems}
            groups={groups}
            folded={folded}
            onToggleFold={onToggleFold}
            settingsTo={settingsTo}
            switcher={switcher(false)}
            className="min-h-full w-full! border-r-0"
          />
        </SheetContent>
      </Sheet>
      <div className="flex min-h-0 flex-1">
        {/* SHELL-01: one sidebar from tablet width up. It is the icon rail
          where there is no room for the full navigation or when the user
          has minimised it, and the full sidebar otherwise — same items,
          same order, same place. On a phone a 48px rail costs an eighth of
          the screen, so there the same sidebar opens as a drawer from the
          menu button in the header. */}
        <NavRail
          className={collapsed ? 'hidden md:flex' : 'hidden md:flex xl:hidden'}
          primaryItems={primaryItems}
          groups={groups}
          settingsTo={settingsTo}
          switcher={switcher(true)}
        />
        {collapsed ? null : (
          <SideNav
            pinned={data.pinned}
            counts={data.counts}
            primaryItems={primaryItems}
            groups={groups}
            folded={folded}
            onToggleFold={onToggleFold}
            settingsTo={settingsTo}
            switcher={switcher(false)}
            className="hidden xl:flex"
          />
        )}
        <main id="main" className="flex min-w-0 flex-1 bg-bg">
          {children}
        </main>
      </div>
    </>
  )
}

function NavRail({
  className,
  primaryItems,
  groups,
  settingsTo,
  switcher,
}: {
  className?: string
  primaryItems: NavItem[]
  groups: NavGroup[]
  settingsTo: string
  switcher: React.ReactNode
}) {
  const homeSelected = useRouterState({
    select: (state) => isHomePage(state.location.pathname),
  })

  const selectedProps = {
    className: 'bg-selection text-fg!',
    'aria-current': 'page' as const,
  }

  return (
    <nav
      data-print-hide
      aria-label={t('settings.shell.appShell.mainAria')}
      className={cn(
        'w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-border bg-surface py-2',
        className,
      )}
    >
      {switcher}
      {[...primaryItems, ...groups.flatMap((g) => [null, ...g.items])].map(
        (i, n) =>
          i === null ? (
            <div key={n} className="my-1 h-px w-6 bg-border-subtle" />
          ) : (
            <Tooltip key={i.label} content={i.label}>
              <Link
                {...i.link}
                aria-label={i.label}
                activeOptions={{ exact: i.label === 'Home' }}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
                activeProps={selectedProps}
                inactiveProps={
                  i.label === 'Home' && homeSelected ? selectedProps : undefined
                }
              >
                <Icon name={i.icon} size={16} />
              </Link>
            </Tooltip>
          ),
      )}
      <div className="flex-1" />
      <Tooltip content={t('settings.shell.appShell.settingsTooltip')}>
        <Link
          to={settingsTo}
          aria-label={t('settings.shell.appShell.settingsAria')}
          className="flex size-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
          activeProps={{
            className: 'bg-selection text-fg!',
            'aria-current': 'page',
          }}
        >
          <Icon name="settings" size={16} />
        </Link>
      </Tooltip>
    </nav>
  )
}

function TopBar({
  data,
  unreadIds,
  onMarkNotificationsRead,
  onSearch,
  createOpen,
  onCreateOpenChange,
  navCollapsed,
  onToggleNav,
  onOpenNav,
  client,
  signOutRequest,
}: {
  data: ShellData
  unreadIds: ReadonlySet<string>
  onMarkNotificationsRead: (ids: string[]) => Promise<void>
  onSearch: () => void
  createOpen: boolean
  onCreateOpenChange: (open: boolean) => void
  navCollapsed: boolean
  onToggleNav: () => void
  onOpenNav: () => void
  client: DataClient
  signOutRequest: () => Promise<{
    data?: { success?: boolean } | null
    error?: { message?: string } | null
  }>
}) {
  const platform = usePlatform()

  // The search page has its own search box; a second one above it says the
  // same thing. Ctrl+K still opens the palette from anywhere.
  const onSearchPage = useRouterState({
    select: (state) => state.location.pathname === '/search',
  })

  return (
    <header
      data-print-hide
      className="flex h-topbar shrink-0 standalone:box-content standalone:pt-[env(safe-area-inset-top)] items-center gap-2 border-b border-border bg-surface px-2 max-md:border-transparent max-md:bg-bg md:gap-3 md:px-3"
    >
      <IconButton
        variant="quiet"
        icon="panelLeft"
        label={t('settings.shell.appShell.openNavigation')}
        aria-haspopup="dialog"
        onClick={onOpenNav}
        className="md:hidden"
      />
      {/* SHELL-01: it minimises the sidebar to the icon rail and expands it
          again — the sidebar itself never moves and never becomes a drawer.
          The full sidebar only renders from `xl` up, so below that breakpoint
          the control has nothing to minimise and is hidden rather than
          claiming a state the frame cannot show. */}
      <IconButton
        variant="quiet"
        icon="panelLeft"
        label={
          navCollapsed
            ? t('settings.shell.appShell.expandNavigation')
            : t('settings.shell.appShell.minimiseNavigation')
        }
        aria-keyshortcuts="Control+\\ Meta+\\"
        onClick={onToggleNav}
        className="max-xl:hidden"
      />
      {/* MOB-01.1: on a phone the header carries a back button, because the
          sidebar that would otherwise show where you came from is hidden. It is
          absent on the top-level destinations, where there is nowhere to go back
          to. */}
      <Link
        to="/"
        className="flex shrink-0 items-center gap-2 xl:w-[208px] text-heading text-fg no-underline hover:text-fg hover:no-underline"
      >
        <BrandMark size={22} />
        <span className="max-md:sr-only">
          {t('settings.shell.appShell.sheetbase')}
        </span>
      </Link>
      {/* The phone search button is `size-10` below `md`, so the container keeps
          room for it: squeezed below its content the icon overflowed the box
          (justify-end) and painted over the brand link. */}
      <div className="flex min-w-0 flex-1 justify-end md:justify-center">
        <IconButton
          variant="quiet"
          icon="search"
          label={t('common.actions.search')}
          onClick={onSearch}
          className="md:hidden"
        />
        <button
          type="button"
          onClick={onSearch}
          aria-keyshortcuts="Meta+K Control+K"
          hidden={onSearchPage}
          className="flex h-[30px] w-[460px] max-w-full max-md:hidden cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-muted pl-2.5 pr-2 text-left font-[inherit] text-body text-fg-muted hover:border-border-strong"
        >
          <Icon name="search" size={14} />
          <span className="flex-1 truncate">
            {t('common.actions.search')}
            <span className="max-xl:hidden">
              {' '}
              {t('settings.shell.appShell.experimentsSamplesDatasets')}
            </span>
          </span>
          <Kbd>{formatShortcut('mod+k', platform)}</Kbd>
        </button>
      </div>
      <NewMenu open={createOpen} onOpenChange={onCreateOpenChange} />
      <ContextHelp />
      <Notifications
        client={client}
        items={data.notifications}
        unreadIds={unreadIds}
        onMarkRead={onMarkNotificationsRead}
      />
      <AccountMenu
        me={data.me}
        client={client}
        signOutRequest={signOutRequest}
      />
    </header>
  )
}

function WorkspaceSwitcher({
  workspace,
  workspaces,
  onSwitch,
  extra,
  compact = false,
}: {
  workspace: { id: string; name: string } | null
  workspaces: { id: string; name: string }[]
  onSwitch: (workspaceId: string) => Promise<void>
  extra?: React.ReactNode

  compact?: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [open, setOpen] = useState(false)

  async function choose(workspaceId: string) {
    setError(null)
    setPending(true)

    try {
      await onSwitch(workspaceId)
      setOpen(false)
    } catch {
      setError(t('settings.shell.appShell.workspaceCouldOpened'))
    } finally {
      setPending(false)
    }
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)

        if (!next) setError(null)
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="quiet"
            aria-label={t('settings.shell.appShell.switchWorkspaceAria')}
            className={
              compact
                ? 'mb-1 size-8 shrink-0 px-0 font-semibold'
                : 'mb-1 h-8 w-full min-w-0 justify-between gap-1.5 px-2 font-medium'
            }
          />
        }
      >
        {/* `truncate` only ellipsizes a flex child that is allowed to shrink. */}
        <span className="min-w-0 truncate">
          {compact
            ? (workspace?.name ?? '').slice(0, 1).toUpperCase()
            : (workspace?.name ?? t('settings.shell.appShell.workspace'))}
        </span>
        {compact ? null : (
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M3 4.5l3 3 3-3" />
          </svg>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[240px]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t('settings.shell.appShell.workspaces')}
          </DropdownMenuLabel>
          {workspaces.map((item) => (
            <DropdownMenuItem
              key={item.id}
              icon={item.id === workspace?.id ? 'check' : undefined}
              disabled={pending}
              closeOnClick={false}
              onClick={() => {
                if (item.id === workspace?.id) {
                  setOpen(false)

                  return
                }

                void choose(item.id)
              }}
            >
              {item.name}
            </DropdownMenuItem>
          ))}
          {extra}
        </DropdownMenuGroup>
        {error ? (
          <div className="p-1">
            <Notice tone="bad">{error}</Notice>
          </div>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const PlanDialog = lazy(() =>
  import('#/components/planner/plan-dialog').then((module) => ({
    default: module.PlanDialog,
  })),
)

const PRIMARY_BUTTON = 'max-md:size-8 max-md:px-0'

function PrimaryButton({ primary }: { primary: PrimaryCreate }) {
  const inPlace = useHasPageCreate(primary.kind)
  const runPageCreate = useRunPageCreate()

  const variant = primary.emphasis === 'primary' ? 'primary' : 'secondary'

  // Inviting people is only offered where the members page can do it.
  if (primary.kind === 'invite' && !inPlace) return null

  if (primary.hidden) return null

  const label = <span className="max-md:hidden">{primary.label}</span>

  if (inPlace)
    return (
      <Button
        variant={variant}
        icon="plus"
        aria-label={primary.label}
        data-testid="new-primary"
        className={PRIMARY_BUTTON}
        onClick={() => runPageCreate?.(primary.kind)}
      >
        {label}
      </Button>
    )

  return (
    <Button
      variant={variant}
      icon="plus"
      nativeButton={false}
      aria-label={primary.label}
      data-pane-link=""
      data-testid="new-primary"
      className={PRIMARY_BUTTON}
      render={
        // SAFETY: the primary action's destination is a route path and

        <Link to={primary.to as never} search={primary.search as never} />
      }
      onClick={openAnchorBesideOnAlt}
    >
      {label}
    </Button>
  )
}

/** The record open on the shared record page, and which list its model is in. */
function useOpenRecord(pathname: string): OpenRecord | null {
  const recordId = /^\/records\/([^/]+)/.exec(pathname)?.[1] ?? ''

  const record = useQuery({
    queryKey: notebookQueryKeys.record(recordId),
    queryFn: () => fetchRecord(notebookDataClient, recordId),
    enabled: Boolean(recordId),
  })

  const kind = record.data?.kind
  const model = useWorkspaceRecordModel(kind ?? '')

  const incidentLogs = useQuery({
    queryKey: qualityKeys.incidentModels,
    queryFn: () => fetchIncidentModels(notebookDataClient),
    enabled: Boolean(kind),
    staleTime: 60_000,
  })

  if (!kind) return null

  if (model.data?.is_registry) return { kind, list: 'registry' }

  return incidentLogs.data?.some((log) => log.key === kind)
    ? { kind, list: 'incident' }
    : { kind }
}

function NewMenu({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const ai = usePageAi()

  const [planOpen, setPlanOpen] = useState(false)

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  const search = createMenuSearch(pathname)

  const primary = primaryCreate(
    pathname,
    useOpenRecord(pathname),
    useSettingsAddLabel(),
  )

  const href = useRouterState({ select: (state) => state.location.href })
  const previousHref = useRef(href)
  useEffect(() => {
    if (previousHref.current === href) return
    previousHref.current = href
    onOpenChange(false)
  }, [href, onOpenChange])

  return (
    <>
      <div
        data-testid="new-split"
        className="flex shrink-0 items-stretch"
        onContextMenu={(event) => {
          event.preventDefault()
          onOpenChange(true)
        }}
      >
        {primary.kind === 'menu' ? null : <PrimaryButton primary={primary} />}
        <DropdownMenu open={open} onOpenChange={onOpenChange}>
          {/* Where the page has an item of its own to create, the rest of the
              menu has no button: a right-click or a long press on the + opens
              it, and so does the shortcut. The empty anchor only gives it
              somewhere to hang. Elsewhere the button is the menu. */}
          <DropdownMenuTrigger
            nativeButton={primary.kind === 'menu'}
            render={
              primary.kind === 'menu' ? (
                <Button
                  variant="secondary"
                  icon="plus"
                  aria-label={primary.label}
                  data-testid="new-primary"
                  className={PRIMARY_BUTTON}
                />
              ) : (
                <span aria-hidden className="size-0" tabIndex={-1} />
              )
            }
          >
            {primary.kind === 'menu' ? (
              <span className="max-md:hidden">{primary.label}</span>
            ) : null}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-[240px]"

            onDragStart={() => window.setTimeout(() => onOpenChange(false), 0)}
          >
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="flask"
              hint="E"
              render={<Link to="/experiments/new" search={search.experiment} />}
            >
              {t('settings.shell.appShell.experiment')}
            </DropdownMenuLinkItem>
            {ai.live ? (
              <DropdownMenuItem
                icon="spark"
                data-testid="new-experiment-from-plan"
                onClick={() => setPlanOpen(true)}
              >
                {t('settings.shell.appShell.experimentFromPlan')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="tube"
              hint="S"
              render={<Link to="/samples" search={search.sample} />}
            >
              {t('settings.shell.appShell.sample')}
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="folder"
              render={<Link to="/projects" search={{ new: true }} />}
            >
              {t('settings.shell.appShell.project')}
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="table"
              render={<Link to="/sheets/new" search={search.sheet} />}
            >
              {t('settings.shell.appShell.workingSheet')}
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="chart"
              render={<Link to="/analysis/new" search={{ mode: 'chart' }} />}
            >
              {t('settings.shell.appShell.analysis')}
            </DropdownMenuLinkItem>
            <DropdownMenuSeparator />
            <DropdownMenuLinkItem
              data-pane-link=""
              onClick={openAnchorBesideOnAlt}
              icon="upload"
              hint="I"
              render={<Link to="/import" search={search.import} />}
            >
              {t('settings.shell.appShell.importData')}
            </DropdownMenuLinkItem>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                {t('settings.shell.appShell.labLibrary')}
              </DropdownMenuLabel>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="box"
                render={<Link to="/materials" search={{ new: true }} />}
              >
                {t('settings.shell.appShell.materialLot')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="plug"
                render={<Link to="/instruments" search={{ new: true }} />}
              >
                {t('settings.shell.appShell.instrument')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="template"
                render={<Link to="/templates" search={{ new: true }} />}
              >
                {t('settings.shell.appShell.template')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="protocol"
                render={<Link to="/protocols" search={{ new: true }} />}
              >
                {t('settings.shell.appShell.protocol')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="pipeline"
                render={<Link to="/pipelines" search={{ new: true }} />}
              >
                {t('settings.shell.appShell.pipeline')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                icon="schema"
                render={<Link to="/models" search={{ create: true }} />}
              >
                {t('settings.shell.appShell.model')}
              </DropdownMenuLinkItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {planOpen ? (
        <Suspense fallback={null}>
          <PlanDialog open onOpenChange={setPlanOpen} />
        </Suspense>
      ) : null}
    </>
  )
}

function notificationLink(target: NotificationTarget) {
  switch (target.kind) {
    case 'pipeline-run':
      return {
        to: '/pipelines/runs/$runId' as const,
        params: { runId: target.id },
      }
    case 'dataset':
      return {
        to: '/datasets/$datasetId' as const,
        params: { datasetId: target.id },
      }
    case 'sample':
      return {
        to: '/samples/$sampleId' as const,
        params: { sampleId: target.id },
      }
    case 'sheet':
      return {
        to: '/sheets/$sheetId' as const,
        params: { sheetId: target.id },
      }
    default:
      return {
        to: '/records/$recordId' as const,
        params: { recordId: target.id },
      }
  }
}

function Notifications({
  client,
  items,
  unreadIds,
  onMarkRead,
}: {
  client: DataClient
  items: Notification[]
  unreadIds: ReadonlySet<string>
  onMarkRead: (ids: string[]) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unread = unreadIds.size
  const work = useBackgroundTasks(client)

  const running =
    work.tasks.filter(isTaskOpen).length + work.moves.filter(isMoveBusy).length

  async function markRead(ids: string[]): Promise<boolean> {
    setError(null)
    setPending(true)

    try {
      await onMarkRead(ids)

      return true
    } catch {
      setError(t('settings.shell.appShell.notificationsCouldMarked'))

      return false
    } finally {
      setPending(false)
    }
  }

  async function readRow(id: string) {
    if (await markRead([id])) setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)

        if (!next) setError(null)
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="quiet"
            size="icon"
            aria-label={
              (unread
                ? t('settings.shell.appShell.notificationsUnread', { unread })
                : t('settings.shell.appShell.notificationsLabel')) +
              (running
                ? `, ${t('backgroundTasks.bell.working', { count: running })}`
                : '')
            }
            className="relative"
          />
        }
      >
        {running ? <ProgressRing /> : null}
        <Icon name="bell" size={14} />
        {unread ? (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-link ring-2 ring-surface"
          />
        ) : null}
      </PopoverTrigger>
      <PopoverContent className="max-h-[min(var(--available-height),720px)] w-[380px] max-w-[calc(100vw-16px)]">
        <div className="border-b border-border">
          <BackgroundWork
            tasks={work.tasks}
            client={client}
            startedAt={work.startedAt}
            moves={work.moves}
          />
        </div>
        <div className="flex items-center border-b border-border px-3 py-2.5">
          <PopoverTitle className="flex-1 text-heading">
            {t('settings.shell.appShell.notifications')}
          </PopoverTitle>
          <Button
            variant="quiet"
            size="sm"
            disabled={!unread || pending}
            onClick={() => void markRead([...unreadIds])}
          >
            {t('settings.shell.appShell.markRead')}
          </Button>
        </div>
        {error ? (
          <div className="border-b border-border px-3 py-2">
            <Notice tone="bad">{error}</Notice>
          </div>
        ) : null}
        {items.length === 0 ? (
          <p className="px-3 py-2.5 text-label text-fg-muted">
            {t('settings.shell.appShell.nothingNewRight')}
          </p>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            {items.map((n) => {
              const isUnread = unreadIds.has(n.id)

              return (
                <Link
                  key={n.id}
                  {...notificationLink(n.to)}
                  onClick={() => {
                    if (isUnread) void readRow(n.id)
                    else setOpen(false)
                  }}
                  className="grid grid-cols-[8px_1fr_auto] gap-2.5 border-b border-border-subtle px-3 py-2.5 text-label leading-[17px] text-fg no-underline hover:bg-row-hover hover:text-fg hover:no-underline"
                >
                  {isUnread ? (
                    <span
                      aria-label={t('settings.shell.appShell.unreadAria')}
                      className="mt-[5px] size-[7px] rounded-full bg-link"
                    />
                  ) : (
                    <span />
                  )}
                  <span dangerouslySetInnerHTML={{ __html: n.html }} />
                  <span className="whitespace-nowrap text-fg-muted">
                    {n.when}
                  </span>
                </Link>
              )
            })}
          </div>
        )}
        <div className="bg-surface-muted px-3 py-2 text-label">
          <Link to="/inbox">{t('settings.shell.appShell.openInbox')}</Link> ·{' '}
          <Link to="/settings/account/notifications">
            {t('settings.shell.appShell.notificationSettings')}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}

let deviceOfflineStore: ReturnType<typeof createOfflineEditStore> | null = null

function offlineEditStore() {
  deviceOfflineStore ??= createOfflineEditStore(createIndexedDbStorage())

  return deviceOfflineStore
}

function ViewAsSection({ currentId }: { currentId: string }) {
  const people = useQuery({
    queryKey: ['demo-personas'],
    queryFn: () => listDemoPersonasFn(),
    staleTime: 60_000,
  })

  if (!people.data || people.data.length < 2) return null

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>
          {t('settings.shell.appShell.viewAs')}
        </DropdownMenuLabel>
        <div className="max-h-80 overflow-y-auto">
          {people.data.map((person) => (
            <DropdownMenuItem
              key={person.id}
              icon={person.id === currentId ? 'check' : undefined}
              hint={roleLabel(person.role)}
              onClick={() => {
                writeViewAsCookie(person.id)
                window.location.reload()
              }}
            >
              {person.name}
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuGroup>
    </>
  )
}

function AccountMenu({
  me,
  client,
  signOutRequest,
}: {
  me: ShellData['me']
  client: DataClient
  signOutRequest: () => Promise<{
    data?: { success?: boolean } | null
    error?: { message?: string } | null
  }>
}) {
  const profile = useQuery({
    queryKey: myProfileQueryKey,
    queryFn: () => fetchMyProfile(client),
    enabled: Boolean(me.id),
    staleTime: 5 * 60_000,
  })

  const initials = profile.data?.initials || me.initials
  const { pref, setPref } = useTheme()
  const navigate = useNavigate()
  const router = useRouter()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function signOut() {
    setSignOutError(null)

    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)

    if (leaving.defaultPrevented) {
      setSignOutError(t('settings.shell.appShell.savePendingEdits'))

      return
    }

    if (!(await requestWorkspaceLeave())) {
      setSignOutError(t('settings.shell.appShell.signOutCancelled'))

      return
    }

    setSigningOut(true)

    try {
      await retainDraftsOnSignOut(
        {
          listScopes: (userId) => offlineEditStore().listScopes(userId),
          listDrafts: (scope) => offlineEditStore().listEdits(scope),
        },
        webSignOutRetentionStorage(window.localStorage),
        me.id,
      ).catch(() => undefined)

      await disablePush().catch(() => undefined)
      applyAppBadge(0)
      const result = await signOutRequest()

      if (result.error || !result.data?.success)
        throw new Error(t('settings.shell.appShell.signOutFailed'))
      await router.options.context.queryClient.cancelQueries()
      router.options.context.queryClient.clear()
      await navigate({
        to: '/sign-in',
        search: { state: 'signed-out' },
        ignoreBlocker: true,
      })
      await router.invalidate()
    } catch {
      setSignOutError(t('settings.shell.appShell.signOutNotConfirmed'))
    } finally {
      setSigningOut(false)
    }
  }

  const choose = (value: ThemePref) => {
    setPref(value)
    void setUserAppearance(client, value).catch(() => undefined)
  }

  const opts: [ThemePref, string][] = [
    ['system', t('settings.shell.appShell.themeSystem')],
    ['light', t('settings.shell.appShell.themeLight')],
    ['dark', t('settings.shell.appShell.themeDark')],
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={t('settings.shell.appShell.accountAria', {
              name: me.name,
            })}
            className="cursor-pointer rounded-full border-0 bg-transparent p-0"
          />
        }
      >
        <Avatar initials={initials} userId={me.id || undefined} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[272px]">
        <div className="flex items-center gap-2.5 p-2">
          <Avatar initials={initials} userId={me.id || undefined} />
          <div className="text-label leading-[17px]">
            <div className="text-body font-semibold">{me.name}</div>
            <div className="text-fg-muted">{roleLabel(me.role)}</div>
          </div>
        </div>
        <DropdownMenuSeparator />
        <div className="px-2 py-1.5">
          <div className="mb-1 text-caption font-medium text-fg-muted">
            {t('settings.shell.appShell.appearance')}
          </div>
          <div
            role="radiogroup"
            aria-label={t('settings.shell.appShell.appearance')}
            className="grid grid-cols-3 gap-0.5 rounded-md bg-surface-muted p-0.5"
          >
            {opts.map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={pref === v}
                onClick={() => choose(v)}
                className={cn(
                  'h-6 cursor-pointer rounded-sm border-0 bg-transparent text-label text-fg-muted',
                  pref === v &&
                    'bg-surface font-medium text-fg shadow-[0_0_0_1px_var(--border)]',
                )}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {me.authFree ? <ViewAsSection currentId={me.id} /> : null}
        {/* On a phone the top bar has no help button and the sidebar is a
            drawer, so these two live here; from tablet up each has its own
            button in the bar or the sidebar, and is not offered twice. */}
        <DropdownMenuSeparator className="md:hidden" />
        <DropdownMenuLinkItem
          icon="help"
          className="md:hidden"
          render={<Link to="/help" />}
        >
          {t('settings.shell.appShell.helpShortcuts')}
        </DropdownMenuLinkItem>
        <DropdownMenuLinkItem
          icon="settings"
          className="md:hidden"
          render={<Link to={settingsHomePath(me.role, me.settingsAccess)} />}
        >
          {t('settings.shell.appShell.settingsAria')}
        </DropdownMenuLinkItem>
        <DropdownMenuSeparator />
        {signOutError ? <Notice tone="bad">{signOutError}</Notice> : null}
        <DropdownMenuItem
          icon="signOut"
          disabled={signingOut}
          closeOnClick={false}
          onClick={() => void signOut()}
        >
          {signingOut
            ? t('settings.shell.appShell.signingOut')
            : t('settings.shell.appShell.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function pinsFoldKey(page: string): string {
  return `pins-${page}`
}

function FoldHeading({
  label,
  folded,
  onToggle,
}: {
  label: string
  folded: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-expanded={!folded}
      aria-label={t(
        folded
          ? 'settings.shell.nav.unfoldGroup'
          : 'settings.shell.nav.foldGroup',
        { group: label },
      )}
      onClick={onToggle}
      className="group/fold flex h-[26px] md:h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-2 pt-2.5 md:pt-1.5 pb-1 md:pb-0.5 text-left text-label leading-[normal] font-medium text-fg-muted hover:text-fg"
    >
      {label}
      <Icon
        name={folded ? 'chevronRight' : 'chevronDown'}
        size={12}
        className="opacity-60 group-hover/fold:opacity-100"
      />
    </button>
  )
}

function NavLink({ item }: { item: NavItem }) {
  const homeSelected = useRouterState({
    select: (state) => isHomePage(state.location.pathname),
  })

  const selectedProps = {
    className: 'bg-nav-selected font-medium hover:bg-nav-selected',
    'aria-current': 'page' as const,
  }

  return (
    <Link
      {...item.link}
      data-pane-link=""
      onClick={openAnchorBesideOnAlt}
      activeOptions={{ exact: item.label === 'Home' }}
      className="flex h-[30px] md:h-[26px] shrink-0 items-center gap-2 rounded-md px-2 text-body leading-[normal] text-fg no-underline hover:bg-surface-hover active:bg-surface-hover hover:text-fg hover:no-underline [&_svg]:text-fg-muted"
      activeProps={selectedProps}
      inactiveProps={
        item.label === 'Home' && homeSelected ? selectedProps : undefined
      }
    >
      <Icon name={item.icon} size={16} />
      {item.label}
      {item.count ? (
        <span className="ml-auto text-label leading-[normal] font-normal text-fg-muted">
          {item.count}
        </span>
      ) : null}
    </Link>
  )
}

function NavEntry({
  item,
  pins,
  folded,
  onToggle,
}: {
  item: NavItem
  pins: ShellData['pinned']
  folded: boolean
  onToggle: () => void
}) {
  if (!pins.length) return <NavLink item={item} />

  return (
    <div className="flex shrink-0 flex-col gap-px">
      <div className="group/pins relative flex">
        <div className="min-w-0 flex-1 [&>a]:pr-8">
          <NavLink item={item} />
        </div>
        <button
          type="button"
          aria-expanded={!folded}
          aria-label={t(
            folded
              ? 'settings.shell.nav.showPins'
              : 'settings.shell.nav.hidePins',
            { page: item.label },
          )}
          onClick={onToggle}
          className="absolute top-[5px] md:top-[3px] right-1 flex size-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"
        >
          <Icon name={folded ? 'chevronRight' : 'chevronDown'} size={12} />
        </button>
      </div>
      {folded ? null : (
        <ul
          aria-label={t('settings.shell.nav.pinnedUnder', { page: item.label })}
          className="m-0 ml-[17px] flex list-none flex-col gap-px border-l border-border p-0 pl-2"
        >
          {pins.map((pin) => (
            <li key={`${pin.kind}:${pin.id}`} className="flex">
              <Link
                to={pin.to}
                data-pane-link=""
                onClick={openAnchorBesideOnAlt}
                title={pin.name}
                className="flex h-[28px] md:h-[24px] min-w-0 flex-1 items-center rounded-md px-2 text-body leading-[normal] text-fg-muted no-underline hover:bg-surface-hover active:bg-surface-hover hover:text-fg hover:no-underline"
                activeProps={{
                  className: 'bg-nav-selected text-fg hover:bg-nav-selected',
                  'aria-current': 'page',
                }}
              >
                <span className="truncate">{pin.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SideNav({
  pinned,
  counts,
  primaryItems,
  groups,
  folded,
  onToggleFold,
  settingsTo,
  switcher,
  className,
}: {
  pinned: ShellData['pinned']
  counts?: ShellData['counts']
  primaryItems: NavItem[]
  groups: NavGroup[]

  folded: ReadonlySet<string>
  onToggleFold: (group: string) => void
  settingsTo: string
  switcher: React.ReactNode
  className?: string
}) {
  const countsByPage = new Map(Object.entries(counts ?? {}))

  const withCount = (item: NavItem): NavItem => {
    const live = countsByPage.get(item.label.toLowerCase())

    return live === null || live === undefined ? item : { ...item, count: live }
  }

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  const pinsByPage = (page: string) => pinned.filter((pin) => pin.page === page)

  const isOpen = (item: NavItem) => {
    const to = String(item.link.to)

    return pathname === to || pathname.startsWith(`${to}/`)
  }

  return (
    <nav
      data-print-hide
      aria-label={t('settings.shell.appShell.mainAria')}
      className={cn(
        'flex w-nav shrink-0 flex-col border-r border-border bg-surface',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto p-2.5 md:p-2">
        {switcher}
        {primaryItems.map((i) => (
          <NavLink key={i.label} item={withCount(i)} />
        ))}
        {groups.map((g) => {
          const isFolded = folded.has(g.key)

          const items = isFolded ? g.items.filter(isOpen) : g.items

          return (
            <div
              key={g.key}
              role="group"
              aria-label={g.label}
              className="contents"
            >
              <FoldHeading
                label={g.label}
                folded={isFolded}
                onToggle={() => onToggleFold(g.key)}
              />
              {items.map((i) => (
                <NavEntry
                  key={i.label}
                  item={withCount(i)}

                  pins={isFolded ? [] : pinsByPage(i.key)}
                  folded={folded.has(pinsFoldKey(i.key))}
                  onToggle={() => onToggleFold(pinsFoldKey(i.key))}
                />
              ))}
            </div>
          )
        })}
      </div>
      {/* Settings is not part of any group: it stays at the bottom, in reach
          however long the list above grows. */}
      <div className="flex shrink-0 flex-col border-t border-border px-2.5 py-2 md:px-2 md:py-1.5">
        <Link
          to={settingsTo}
          data-pane-link=""
          onClick={openAnchorBesideOnAlt}
          className="flex h-[30px] md:h-[26px] shrink-0 items-center gap-2 rounded-md px-2 text-body leading-[normal] text-fg no-underline hover:bg-surface-hover hover:text-fg hover:no-underline [&_svg]:text-fg-muted"
          activeProps={{
            className: 'bg-nav-selected font-medium hover:bg-nav-selected',
            'aria-current': 'page',
          }}
        >
          <Icon name="settings" size={16} />
          {t('settings.shell.appShell.settingsAria')}
        </Link>
      </div>
    </nav>
  )
}
