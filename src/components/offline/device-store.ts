import {
  createIndexedDbStorage,
  createOfflineEditStore,
} from '#/lib/offline/store'
import { requestBackgroundSync } from '#/lib/offline/service-worker'
import type { OfflineEditStore } from '#/lib/offline/store'

let deviceStore: OfflineEditStore | null = null

export function deviceOfflineEditStore(): OfflineEditStore {
  if (!deviceStore) {
    const store = createOfflineEditStore(createIndexedDbStorage())
    deviceStore = {
      ...store,

      async putEdit(scope, draft) {
        const edit = await store.putEdit(scope, draft)
        void requestBackgroundSync()

        return edit
      },
    }
  }

  return deviceStore
}
