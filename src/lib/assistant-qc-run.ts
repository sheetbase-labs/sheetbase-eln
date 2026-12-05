import type { DataClient } from './data-client'
import { acknowledgeQcPoint, setQcBaseline } from './run-qc'
import type { QcAction, QcActionResult } from './assistant-qc'

export async function runQcAction(
  client: DataClient,
  action: QcAction,
): Promise<QcActionResult | undefined> {
  switch (action.kind) {
    case 'qc.set_baseline':
      await setQcBaseline(client, action.seriesId, action.limits)

      return { openHref: '/plates' }
    case 'qc.acknowledge':
      await Promise.all(
        action.pointIds.map((pointId) =>
          acknowledgeQcPoint(client, {
            pointId,
            note: action.note,
            exclude: action.exclude,
          }),
        ),
      )

      return { openHref: '/plates' }
  }
}
