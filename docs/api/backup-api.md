# Backups API

How the workspace's backups are doing, the schedule and a backup on demand are
reachable with a token, from the assistant, over MCP, in pipelines and through
webhooks, the same way as the rest of the lab (see [lab-api.md](lab-api.md) for
scopes and how tokens work). What a backup is and how to restore one is in
[Workspace export and backups](../operations/workspace-export-and-backups.md);
the recovery targets are in [Recovery](../operations/recovery.md).

- Reads need `lab:read`; actions need `lab:write` and run as the person a
  **personal token** belongs to. The database makes the same checks as the app:
  reading needs to see Backups and export, changing the schedule or asking for
  a backup needs to manage it.
- Actions are `POST /api/db/rpc/<name>` with the `p_` arguments. Over MCP they
  run through `sheetbase.lab.act`, under the workspace's agent permissions.
- **Where backups are sent is not on the API.** The off-site bucket and its
  secret key are set only in the app (Settings → Backups and export → Off-site
  copy), because a secret key must never travel through a token. The status
  call tells you whether a bucket is set and when it was last tested, never the
  keys.
- The assistant reads with `sheetbase.backups.read` and proposes a schedule
  change or a backup as confirm cards.
- Webhook events: `workspace.backup.succeeded`, `workspace.backup.failed`,
  `workspace.backup.overdue`, `workspace.backup.settings_changed` and
  `workspace.backup.target_changed`. The first three can start a pipeline.
  Point `workspace.backup.succeeded` at a heartbeat monitor so that silence
  tells you backups have stopped even if the whole server is down. A failed or
  late backup also reaches the workspace's owners and admins as a notification
  (bell, email, phone), at most once a day for the same problem. See
  [event-catalogue.md](event-catalogue.md).

### `get_backup_status`

See the backup schedule, the newest backups and how old the last good one is. The backup schedule (`enabled`, `frequency`, `keepCount`), the ten newest runs, when the last good backup finished (`lastSucceededAt`) and its age in seconds (`recoveryPointAgeSeconds`, the most data a restore would lose), since when backups have been failing (`failingSince`, `lastError`), whether an off-site bucket is set (`offsiteTarget`, without its keys) and whether a requested backup is waiting. Needs to see Backups and export.

Scope: `lab:read`.

| Argument           | Type |                    |
| ------------------ | ---- | ------------------ |
| `p_workspace_id` * | uuid | Your workspace id. |

### `set_backup_settings`

Turn scheduled backups on or off, and set how often and how many to keep. Sets whether the server backs the workspace up by itself, how often (`daily` or `weekly`) and how many good copies to keep (1 to 90). Needs to manage Backups and export. Returns the settings. Sends `workspace.backup.settings_changed`.

Scope: `lab:write`.

| Argument           | Type |                                        |
| ------------------ | ---- | -------------------------------------- |
| `p_workspace_id` * | uuid | Your workspace id.                     |
| `p_enabled` *      | bool | Scheduled backups on or off.           |
| `p_frequency` *    | text | `daily` or `weekly`.                   |
| `p_keep_count` *   | int  | How many good copies to keep, 1 to 90. |

### `request_backup`

Ask for a backup of the whole workspace now. Asks the server to make a backup now, the same archive as the schedule makes, sent to wherever backups go. The server picks the request up within a minute; read `get_backup_status` for the result. Needs to manage Backups and export. Returns `{ requested, alreadyWaiting }`. Sends `workspace.backup.succeeded` or `workspace.backup.failed` when it ends.

Scope: `lab:write`.

| Argument           | Type |                    |
| ------------------ | ---- | ------------------ |
| `p_workspace_id` * | uuid | Your workspace id. |
