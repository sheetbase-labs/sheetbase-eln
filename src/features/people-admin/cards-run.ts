import { z } from 'zod'

import { runRpcAction } from '#/lib/assistant-admin-cards'
import type { DataClient } from '#/lib/data-client'
import { invitationLink } from '#/lib/workspace-admin'

import type { FeatureActionResult } from '../define'
import { PEOPLE_ADMIN_RPC } from './cards'
import type { PeopleAdminAction } from './cards'

export async function runPeopleAdminAction(
  client: Pick<DataClient, 'rpc'>,
  action: PeopleAdminAction,
): Promise<FeatureActionResult | undefined> {
  if (action.kind === 'people_admin.reissue_invitation') {
    const made = await client.rpc<{ token: string }>(
      PEOPLE_ADMIN_RPC[action.kind],
      z.record(z.string(), z.json()).parse(action.params),
    )

    return {
      openHref: action.openHref ?? undefined,
      note: invitationLink(window.location.origin, made.token),
    }
  }

  return runRpcAction(client, PEOPLE_ADMIN_RPC, action)
}
