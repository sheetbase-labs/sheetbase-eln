import { isOpenOrder } from '#/lib/reagent-orders'
import type { ReagentOrder, ReagentOrderStatus } from '#/lib/reagent-orders'
import { t } from '#/copy'

export function openOrderFor(
  orders: readonly ReagentOrder[] | undefined,
  materialRecordId: string,
): ReagentOrder | undefined {
  return orders?.find(
    (order) =>
      order.materialRecordId === materialRecordId && isOpenOrder(order.status),
  )
}

export function orderStatusLabel(status: ReagentOrderStatus): string {
  return t(`library.materials.orders.status.${status}`)
}
