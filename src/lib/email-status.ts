import { createServerFn } from '@tanstack/react-start'

export interface EmailStatus {
  configured: boolean
}

export const emailStatusQueryKeys = {
  status: () => ['email-status'] as const,
}

export const fetchEmailStatusFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<EmailStatus> => {
    const { readSmtpConfig } = await import('./email-delivery.server')

    return { configured: readSmtpConfig() !== null }
  },
)
