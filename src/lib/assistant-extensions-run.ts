import { runPluginOperation } from './extensions/run-client'
import type {
  ExtensionToolAction,
  ExtensionToolActionResult,
} from './assistant-extensions'

export async function runExtensionToolAction(
  action: ExtensionToolAction,
): Promise<ExtensionToolActionResult | undefined> {
  await runPluginOperation(
    {
      extensionKey: action.extensionKey,
      operationId: action.operationId,
      input: action.input,
    },
    async () => true,
    'The plugin could not do that.',
  )

  return undefined
}
