import { Link } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { defaultComponents } from 'streamdown'

import { ObjectLink } from '#/components/ui/object-link'
import {
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'
import { appPathFromHref, recordRefFromPath } from '#/lib/assistant-links'
import { useRecordRef } from '#/lib/record-refs'

function InternalLink({
  path,
  children,
}: {
  path: string
  children: ComponentProps<'a'>['children']
}) {
  const workspace = useWorkspaceNavigation()
  const ref = recordRefFromPath(path)
  const kind = useRecordRef(ref ?? '')

  if (ref && kind) {
    return (
      <ObjectLink kind={kind} identifier={ref} mono={false}>
        {children}
      </ObjectLink>
    )
  }

  return (
    <Link
      to={path}
      className="text-link"
      onClick={(event) => {
        openBesideOnAlt(workspace, path, event)
      }}
    >
      {children}
    </Link>
  )
}

export function AssistantLink(props: ComponentProps<'a'>) {
  const path = appPathFromHref(props.href)

  if (!path) {
    const Default = defaultComponents.a

    return <Default {...props} />
  }

  return <InternalLink path={path}>{props.children}</InternalLink>
}
