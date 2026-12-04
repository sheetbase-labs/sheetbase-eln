import * as React from 'react'

export const DemoSigningContext = React.createContext(false)

export function useDemoSigning(): boolean {
  return React.useContext(DemoSigningContext)
}

export function signatureMethodLabel(
  method: string,
  labels: { demo: string; password: string; session: string },
): string {
  if (method === 'demo') return labels.demo

  if (method === 'password') return labels.password

  return labels.session
}
