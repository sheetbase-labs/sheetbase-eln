import * as React from 'react'
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
} from '@tanstack/react-router'

import { cn } from '#/lib/utils'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import {
  settingsPlaces,
  canOpenSettingsItem,
  settingsItemForPath,
  settingsNavForRole,
} from '#/components/settings/settings-nav'
import type {
  SettingsNavItem,
  SettingsPlace,
} from '#/components/settings/settings-nav'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { EmptyState } from '#/components/ui/empty-state'
import { Notice } from '#/components/ui/alert'
import { SettingsHeader } from '#/components/settings/settings-page'
import { SectionLayout } from '#/components/ui/layout'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { settingsAccessOf } from '#/lib/settings-access'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'

export const Route = createFileRoute('/settings')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: SettingsLayout,
})

function SettingsLayout() {
  const { pathname } = useLocation()
  const { context } = Route.useRouteContext()
  const role = context.workspace?.role
  const access = settingsAccessOf(context.workspace)
  const pluginPages = usePluginPoints().settingsPages

  const nav = React.useMemo(() => {
    const base = settingsNavForRole(role, access)

    const added: SettingsNavItem[] = pluginPages.map((page) => ({
      place: 'workspace',
      cluster: t('plugins.page.cluster'),
      label: page.declaration.title,
      link: {
        to: '/settings/workspace/plugin-pages/$key/$id',
        params: { key: page.extensionKey, id: page.id },
      },
      match: (path) =>
        path ===
        `/settings/workspace/plugin-pages/${page.extensionKey}/${page.id}`,
      area: 'general',
    }))

    return {
      ...base,
      workspace: [
        ...base.workspace,
        ...added.filter((item) => canOpenSettingsItem(item, role, access)),
      ],
    }
  }, [role, access, pluginPages])

  const [pickerOpen, setPickerOpen] = React.useState(false)

  React.useEffect(() => {
    setPickerOpen(false)
  }, [pathname])

  const current =
    settingsItemForPath(pathname) ??
    nav.workspace.find((item) => item.match(pathname))

  const place: SettingsPlace = current?.place ?? 'account'
  const places = settingsPlaces.filter((p) => nav[p.key].length > 0)
  const sections = nav[place]

  const allowed = !current || canOpenSettingsItem(current, role, access)

  const viewOnly =
    allowed &&
    current?.area != null &&
    access[current.area] === 'view' &&
    !(role && current.alwaysFor?.includes(role))

  const item = (i: SettingsNavItem) => {
    const on = i.match(pathname)

    return (
      <Link
        key={i.label}
        {...i.link}
        aria-current={on ? 'page' : undefined}
        className={cn(
          'group/item flex items-center gap-2 rounded-md px-2.5 py-1 text-body text-fg no-underline transition-colors hover:bg-surface-hover hover:text-fg hover:no-underline',
          on && 'bg-nav-selected font-medium hover:bg-nav-selected',
        )}
      >
        {i.icon ? (
          <Icon
            name={i.icon}
            size={15}
            className={cn(
              'shrink-0 text-fg-muted transition-colors group-hover/item:text-fg',
              on && 'text-fg',
            )}
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{i.label}</span>
        {String(i.link.to).startsWith('/settings') ? null : (
          <Icon
            name="arrowUpRight"
            size={12}
            className="ml-1 inline text-fg-muted"
          />
        )}
      </Link>
    )
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <nav
          aria-label={t('settings.page.settingsSections')}
          className="hidden w-[220px] shrink-0 flex-col gap-px overflow-y-auto border-r border-border-subtle px-2 py-3 lg:flex"
        >
          {places.map((p) => {
            const open = p.key === place

            const first =
              nav[p.key].find((i) =>
                String(i.link.to).startsWith('/settings'),
              ) ?? nav[p.key][0]

            return (
              <div
                key={p.key}
                role="group"
                aria-label={p.label}
                className="contents"
              >
                {open ? (
                  <div
                    className={cn(
                      'flex h-[22px] items-center gap-1 px-2.5 text-label font-medium text-fg-muted',
                      p.key !== places[0]?.key && 'mt-2',
                    )}
                  >
                    {p.label}
                    <Icon name="chevronDown" size={12} />
                  </div>
                ) : (
                  <Link
                    {...first.link}
                    className={cn(
                      'flex h-[22px] items-center gap-1 rounded-md px-2.5 text-label font-medium text-fg-muted no-underline hover:bg-surface-hover hover:text-fg hover:no-underline',
                      p.key !== places[0]?.key && 'mt-2',
                    )}
                  >
                    {p.label}
                    <Icon name="chevronRight" size={12} />
                  </Link>
                )}
                {open
                  ? sections.map((i, n) => (
                      <div key={i.label} className="contents">
                        {i.cluster && i.cluster !== sections[n - 1]?.cluster ? (
                          <div className="px-2.5 pt-2 pb-0.5 text-caption text-fg-faint">
                            {i.cluster}
                          </div>
                        ) : null}
                        {item(i)}
                      </div>
                    ))
                  : null}
              </div>
            )
          })}
        </nav>
        <div className="shrink-0 border-b border-border-subtle px-4 py-2 md:px-6 lg:hidden">
          <DropdownMenu open={pickerOpen} onOpenChange={setPickerOpen}>
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label={t('settings.page.settingsSections')}
                  className="w-full justify-between"
                />
              }
            >
              <span className="flex min-w-0 items-center gap-2">
                {current?.icon ? (
                  <Icon name={current.icon} size={15} className="shrink-0" />
                ) : null}
                <span className="truncate">
                  {nav[place].find((i) => i.match(pathname))?.label ??
                    t('settings.page.settingsSections')}
                </span>
              </span>
              <Icon name="chevronDown" size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="max-h-[70dvh] w-(--anchor-width) min-w-[240px] overflow-y-auto"
            >
              {places.map((p) => (
                <DropdownMenuGroup key={p.key}>
                  <DropdownMenuLabel>{p.label}</DropdownMenuLabel>
                  {nav[p.key].map((i) => (
                    <DropdownMenuLinkItem
                      key={i.label}
                      render={<Link {...i.link} />}
                      icon={i.icon}
                      onClick={() => setPickerOpen(false)}
                      aria-current={i.match(pathname) ? 'page' : undefined}
                      className={cn(
                        i.match(pathname) && 'bg-nav-selected font-medium',
                      )}
                    >
                      {i.label}
                    </DropdownMenuLinkItem>
                  ))}
                </DropdownMenuGroup>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div
          data-settings-content
          className="@container/settings relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto"
        >
          <SectionLayout mode="settings">
            {!allowed ? (
              <>
                <SettingsHeader title={current.label} />
                <div className="px-4 md:px-6">
                  <EmptyState
                    icon="lock"
                    title={t('settings.page.roleOpenSection')}
                    description={t(
                      'settings.page.workspaceAdminChoosesDescription',
                    )}
                    action={
                      <Button
                        nativeButton={false}
                        render={<Link to="/settings/account/profile" />}
                      >
                        {t('settings.page.openProfileSettings')}
                      </Button>
                    }
                  />
                </div>
              </>
            ) : viewOnly ? (
              <>
                <div className="px-4 pt-3 md:px-6">
                  <Notice>{t('settings.page.viewSettingsRole')}</Notice>
                </div>
                {/* A disabled fieldset turns every control inside it read-only. */}
                <fieldset
                  disabled
                  className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0"
                >
                  <Outlet />
                </fieldset>
              </>
            ) : (
              <Outlet />
            )}
          </SectionLayout>
        </div>
      </div>
    </div>
  )
}
