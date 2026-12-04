import { useRef } from 'react'
import type { RefObject } from 'react'

import { Icon } from '#/components/icons'
import { PaneDataAccess } from '#/components/data-access/data-access-panel'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { currentPlatform, formatShortcut } from '#/lib/shortcuts'
import { modeLabel } from '#/lib/workspace-state'
import { rich, t } from '#/copy'
import type {
  LinkLetter,
  PaneKind,
  PaneMode,
  WorkspacePane,
} from '#/lib/workspace-state'

export interface PaneCrumb {
  label: string
  href?: string
}

export interface PaneHeaderLink {
  letter: LinkLetter
  role: 'drives' | 'follows'
}

export interface PaneHeaderProps {
  pane: WorkspacePane
  number: number

  alone?: boolean
  focused: boolean
  primary: boolean
  mode: PaneMode
  kind: PaneKind
  link?: PaneHeaderLink

  newer?: string

  crumbs?: PaneCrumb[]
  onCrumb: (href: string) => void

  dataAccess?: boolean
  onShelf: boolean
  maximized: boolean
  canClose: boolean
  canLink: boolean
  onFocus: () => void
  onBack: () => void
  onForward: () => void
  onPin: () => void
  onMakePrimary: () => void
  onMaximize: () => void
  onClose: () => void
  onSplit: (direction: 'row' | 'column') => void
  onToggleLink: () => void
  onMakeDriver: () => void
  onCompareNewer: () => void
  onCopyLink: () => void

  onShare?: () => void

  trailTarget?: string
  onSaveTrail: () => void
}

function key(binding: string) {
  return formatShortcut(binding, currentPlatform())
}

export function PaneHeader(props: PaneHeaderProps) {
  const splitting = useRef(false)

  const split = (direction: 'row' | 'column') => {
    splitting.current = true
    props.onSplit(direction)
  }

  const { pane, mode, kind, link, newer } = props
  const title = pane.title

  const path = props.crumbs ?? []
  const parents = path.at(-1)?.label === title ? path.slice(0, -1) : path

  return (
    <div className="mx-ph" data-pane-header>
      {/* With one pane there is nothing to number or focus. */}
      {props.alone ? null : (
        <button
          type="button"
          className="mx-num"
          aria-label={t('projects.paneHeader.focus', { number: props.number })}
          title={t('projects.paneHeader.focusTitle', {
            number: props.number,
            shortcut: key(`mod+${props.number}`),
          })}
          onClick={props.onFocus}
        >
          {props.number}
        </button>
      )}
      <span className="mx-type" title={kind.label}>
        <Icon name={kind.icon} size={16} />
      </span>
      {parents.length > 0 ? (
        <nav
          aria-label={t('projects.paneHeader.breadcrumb')}
          data-pane-path
          className="mx-path"
        >
          {parents.map((crumb) => (
            <span key={crumb.href ?? crumb.label} className="contents">
              {crumb.href ? (
                // react-doctor-disable-next-line react-doctor/no-prevent-default -- A plain click moves this pane to the crumb's page; every modified click falls through so the browser can open the link in a new tab or window.
                <a
                  href={crumb.href}
                  className="mx-crumb is-link"
                  onClick={(event) => {
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return
                    event.preventDefault()
                    props.onCrumb(crumb.href!)
                  }}
                >
                  {crumb.label}
                </a>
              ) : (
                <span className="mx-crumb">{crumb.label}</span>
              )}
              <span className="mx-chev" aria-hidden="true">
                ›
              </span>
            </span>
          ))}
        </nav>
      ) : pane.identifier ? (
        <span className="mx-id">{pane.identifier}</span>
      ) : null}
      <span className="mx-title" title={pane.href}>
        {title}
      </span>
      <ModeBadge mode={mode} />
      {newer ? (
        <button
          type="button"
          className="mx-newer"
          title={t('projects.paneHeader.compareNewer')}
          onClick={props.onCompareNewer}
        >
          {rich('projects.paneHeader.newer', {
            revision: newer,
            b: (children) => <b>{children}</b>,
          })}
        </button>
      ) : null}
      {link ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="mx-link"
            data-link={link.letter}
            aria-label={t(
              link.role === 'drives'
                ? 'projects.paneHeader.linkDrivesLabel'
                : 'projects.paneHeader.linkFollowsLabel',
              { letter: link.letter.toUpperCase() },
            )}
          >
            <i aria-hidden="true" />
            <b>{link.letter.toUpperCase()}</b>
            <span>
              {link.role === 'drives'
                ? t('projects.paneHeader.drives')
                : t('projects.paneHeader.follows')}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {link.role === 'follows' ? (
              <DropdownMenuItem onClick={props.onMakeDriver}>
                {t('projects.paneHeader.makeDriver')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={props.onToggleLink} hint={key('mod+l')}>
              {t('projects.paneHeader.unlink')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <span className="mx-sp" />
      <PaneActions
        props={props}
        title={title}
        onSplit={split}
        splitting={splitting}
      />
    </div>
  )
}

function PaneActions({
  props,
  title,
  onSplit,
  splitting,
}: {
  props: PaneHeaderProps
  title: string
  onSplit: (direction: 'row' | 'column') => void
  splitting: RefObject<boolean>
}) {
  const { pane } = props

  return (
    <span className="mx-acts">
      {/* Filled by the page in this pane (a record's Follow bell); see
          `PaneHeaderSlot`. Empty, it takes no room. */}
      <span className="mx-page-acts" data-pane-page-actions />
      {props.dataAccess ? <PaneDataAccess href={pane.href} /> : null}
      <button
        type="button"
        className="mx-act is-opt"
        aria-pressed={props.onShelf}
        aria-label={
          props.onShelf
            ? t('projects.paneHeader.onShelf')
            : t('projects.paneHeader.pin')
        }
        title={t('projects.paneHeader.pinTitle', {
          label: props.onShelf
            ? t('projects.paneHeader.onShelf')
            : t('projects.paneHeader.pin'),
        })}
        onClick={props.onPin}
      >
        {props.onShelf ? (
          <Icon name="pinOff" size={14} aria-hidden="true" />
        ) : (
          <Icon name="pin" size={14} aria-hidden="true" />
        )}
      </button>
      {!props.primary ? (
        <button
          type="button"
          className="mx-act is-opt"
          aria-label={t('projects.paneHeader.makePrimary')}
          title={t('projects.paneHeader.makePrimaryTitle', {
            shortcut: key('mod+shift+p'),
          })}
          onClick={props.onMakePrimary}
        >
          <Icon name="edit" size={14} />
        </button>
      ) : null}
      {/* Maximise stays even in a narrow pane: the More menu does not repeat it. */}
      <button
        type="button"
        className="mx-act"
        aria-pressed={props.maximized}
        aria-label={
          props.maximized
            ? t('projects.paneHeader.restore')
            : t('projects.paneHeader.maximise')
        }
        title={t('projects.paneHeader.shortcutTitle', {
          label: props.maximized
            ? t('projects.paneHeader.restore')
            : t('projects.paneHeader.maximise'),
          shortcut: key('mod+shift+enter'),
        })}
        onClick={props.onMaximize}
      >
        {props.maximized ? (
          <Icon name="minimize" size={14} aria-hidden="true" />
        ) : (
          <Icon name="maximize" size={14} aria-hidden="true" />
        )}
      </button>
      <PaneMoreMenu
        props={props}
        title={title}
        onSplit={onSplit}
        splitting={splitting}
      />
      {/* The last pane cannot close, so it shows no close button. */}
      {props.canClose ? (
        <button
          type="button"
          className="mx-act"
          aria-label={t('projects.paneHeader.closeLabel', { title })}
          title={t('projects.paneHeader.shortcutTitle', {
            label: t('projects.paneHeader.closePane'),
            shortcut: key('mod+w'),
          })}
          onClick={props.onClose}
        >
          <Icon name="x" size={14} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  )
}

function PaneMoreMenu({
  props,
  title,
  onSplit,
  splitting,
}: {
  props: PaneHeaderProps
  title: string
  onSplit: (direction: 'row' | 'column') => void
  splitting: RefObject<boolean>
}) {
  const { pane, link } = props

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="mx-act"
        aria-label={t('projects.paneHeader.moreActions', { title })}
      >
        <Icon name="more" size={14} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"

        finalFocus={() => {
          if (!splitting.current) return true
          splitting.current = false

          return false
        }}
      >
        <DropdownMenuItem onClick={() => onSplit('row')} hint={key('mod+\\')}>
          {t('projects.paneHeader.splitRight')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => onSplit('column')}
          hint={key('mod+shift+\\')}
        >
          {t('projects.paneHeader.splitBelow')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!props.primary ? (
          <DropdownMenuItem
            onClick={props.onMakePrimary}
            hint={key('mod+shift+p')}
          >
            {t('projects.paneHeader.makePrimary')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={props.onPin} hint="P">
          {props.onShelf
            ? t('projects.paneHeader.removeFromShelf')
            : t('projects.paneHeader.pin')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={props.onToggleLink}
          disabled={!link && !props.canLink}
          hint={key('mod+l')}
        >
          {link
            ? t('projects.paneHeader.unlink')
            : t('projects.paneHeader.linkNext')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={props.onBack}
          disabled={pane.trail.length === 0}
          hint={key('mod+[')}
        >
          {t('projects.paneHeader.back')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={props.onForward}
          disabled={pane.forward.length === 0}
          hint={key('mod+]')}
        >
          {t('projects.paneHeader.forward')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={props.onCopyLink}>
          {t('projects.paneHeader.copyLink')}
        </DropdownMenuItem>
        {props.onShare ? (
          <DropdownMenuItem onClick={props.onShare}>
            {t('pwa.share.action')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onClick={props.onSaveTrail}
          disabled={!props.trailTarget}
        >
          {props.trailTarget
            ? t('projects.paneHeader.saveTrailOn', {
                target: props.trailTarget,
              })
            : t('projects.paneHeader.saveTrail')}
        </DropdownMenuItem>
        {props.canClose ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={props.onClose} hint={key('mod+w')}>
              {t('projects.paneHeader.closePane')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ModeBadge({ mode }: { mode: PaneMode }) {
  if (mode.kind === 'plain') return null

  if (mode.kind === 'signed' && mode.why) return null

  const label = modeLabel(mode)
  const [lead, revision] = label.split(' · ')

  if (mode.kind === 'editing') return null

  if (mode.kind === 'reviewing') {
    return (
      <span className="mx-mode is-review" data-pane-mode="reviewing">
        <Icon name="comment" size={12} />
        {label}
      </span>
    )
  }

  if (mode.kind === 'signed') {
    return (
      <span className="mx-mode is-signed" data-pane-mode="signed">
        <Icon name="lock" size={12} />
        {label}
      </span>
    )
  }

  return (
    <span className="mx-mode is-ro" data-pane-mode="read-only">
      {lead}
      {revision ? (
        <>
          {' · '}
          <b>{revision}</b>
        </>
      ) : null}
    </span>
  )
}
