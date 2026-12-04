import { toast } from './sonner'

export interface CopyTextOptions {
  readonly copiedMessage?: string

  readonly failedMessage?: string
}

export async function copyText(
  value: string,
  {
    copiedMessage = 'Copied',
    failedMessage = 'Could not copy. Select the value and copy it by hand.',
  }: CopyTextOptions = {},
): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    toast(copiedMessage)
  } catch {
    toast.error(failedMessage)
  }
}
