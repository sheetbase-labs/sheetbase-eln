import { createFileRoute, redirect } from '@tanstack/react-router'

import { ShipmentPage } from '#/components/shipments/shipment-page'
import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/shipments_/$shipmentId')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ShipmentRoute,
})

function ShipmentRoute() {
  const { context } = Route.useRouteContext()
  const { shipmentId } = Route.useParams()

  return (
    <ShipmentPage
      shipmentRef={shipmentId}
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
    />
  )
}
