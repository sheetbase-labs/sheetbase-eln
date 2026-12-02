-- Off-site backups, set in the app, with alerts when one fails or runs late.
--
-- 1. internal.workspace_backup_targets: where a workspace's backups go, an S3
--    compatible bucket on another service. The secret key is sealed by the
--    app (AES-GCM) and never returned; the data API does not expose `internal`.
-- 2. Alert bookkeeping on the backup settings, so a failing job rings once, not
--    every attempt.
-- 3. internal.workspace_backup_requests: "back up now" asked for through the API
--    (the server makes the archive, so the API only queues the request).
-- 4. api.get_backup_status, api.set_backup_settings, api.request_backup.
-- 5. internal.record_backup_alert: tells the owners and admins (bell, email,
--    phone) and emits the webhook event for a failed, late or good backup.
-- 6. The "backup_alert" notification, the webhook names and pipeline triggers.

CREATE TABLE internal.workspace_backup_targets (
    workspace_id uuid PRIMARY KEY REFERENCES api.workspaces (id) ON DELETE CASCADE,
    bucket text NOT NULL,
    endpoint text,
    region text DEFAULT 'us-east-1' NOT NULL,
    access_key_id text NOT NULL,
    secret_sealed text NOT NULL,
    prefix text DEFAULT '' NOT NULL,
    path_style boolean DEFAULT true NOT NULL,
    last_tested_at timestamp with time zone,
    last_test_error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by_user_id text,
    CONSTRAINT chk_workspace_backup_targets_bucket CHECK (length(bucket) BETWEEN 1 AND 255)
);
--> statement-breakpoint
ALTER TABLE internal.workspace_backup_targets OWNER TO migrator;
--> statement-breakpoint

ALTER TABLE internal.workspace_backup_settings
    ADD COLUMN last_alert_kind text,
    ADD COLUMN last_alert_at timestamp with time zone,
    ADD CONSTRAINT chk_workspace_backup_settings_alert CHECK (last_alert_kind IS NULL OR last_alert_kind IN ('failed', 'overdue'));
--> statement-breakpoint

CREATE TABLE internal.workspace_backup_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES api.workspaces (id) ON DELETE CASCADE,
    requested_by_user_id text,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    picked_up_at timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE internal.workspace_backup_requests OWNER TO migrator;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_workspace_backup_requests_waiting
    ON internal.workspace_backup_requests (workspace_id) WHERE picked_up_at IS NULL;
--> statement-breakpoint

-- What the backups page shows, as one document: the schedule, the newest runs,
-- how old the newest good copy is (the recovery point) and where copies go.
CREATE FUNCTION api.get_backup_status(p_workspace_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_settings jsonb;
  v_last_ok timestamptz;
  v_last_failed record;
  v_recent jsonb;
  v_target jsonb;
  v_waiting boolean;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR NOT api.has_settings_access(p_workspace_id, 'backups', 'view') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  SELECT jsonb_build_object('enabled', coalesce(s.enabled, true),
                            'frequency', coalesce(s.frequency, 'daily'),
                            'keepCount', coalesce(s.keep_count, 7))
    INTO v_settings
    FROM (SELECT 1) one
    LEFT JOIN internal.workspace_backup_settings s ON s.workspace_id = p_workspace_id;
  SELECT max(b.started_at) INTO v_last_ok FROM internal.workspace_backups b
   WHERE b.workspace_id = p_workspace_id AND b.status = 'succeeded';
  SELECT b.started_at, b.error INTO v_last_failed FROM internal.workspace_backups b
   WHERE b.workspace_id = p_workspace_id AND b.status = 'failed'
     AND (v_last_ok IS NULL OR b.started_at > v_last_ok)
   ORDER BY b.started_at DESC LIMIT 1;
  SELECT coalesce(jsonb_agg(r ORDER BY (r->>'startedAt') DESC), '[]'::jsonb) INTO v_recent
    FROM (SELECT jsonb_build_object('id', b.id, 'trigger', b.trigger, 'status', b.status,
                                    'startedAt', b.started_at, 'finishedAt', b.finished_at,
                                    'destination', b.destination, 'byteSize', b.byte_size,
                                    'sha256', b.sha256, 'rowCount', b.row_count,
                                    'fileCount', b.file_count, 'error', b.error) AS r
            FROM internal.workspace_backups b
           WHERE b.workspace_id = p_workspace_id
           ORDER BY b.started_at DESC LIMIT 10) q;
  SELECT jsonb_build_object('bucket', t.bucket, 'endpoint', t.endpoint, 'region', t.region,
                            'prefix', t.prefix, 'lastTestedAt', t.last_tested_at,
                            'lastTestError', t.last_test_error)
    INTO v_target FROM internal.workspace_backup_targets t WHERE t.workspace_id = p_workspace_id;
  SELECT EXISTS (SELECT 1 FROM internal.workspace_backup_requests q
                  WHERE q.workspace_id = p_workspace_id AND q.picked_up_at IS NULL) INTO v_waiting;
  RETURN jsonb_build_object(
    'settings', v_settings,
    'lastSucceededAt', v_last_ok,
    'recoveryPointAgeSeconds', CASE WHEN v_last_ok IS NULL THEN NULL
                                    ELSE floor(extract(epoch FROM now() - v_last_ok)) END,
    'failingSince', v_last_failed.started_at,
    'lastError', v_last_failed.error,
    'offsiteTarget', v_target,
    'requestWaiting', v_waiting,
    'recent', v_recent);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.get_backup_status(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.get_backup_status(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.get_backup_status(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.set_backup_settings(p_workspace_id uuid, p_enabled boolean, p_frequency text, p_keep_count integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR NOT api.has_settings_access(p_workspace_id, 'backups', 'manage') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  IF p_enabled IS NULL OR p_frequency NOT IN ('daily', 'weekly')
     OR p_keep_count IS NULL OR p_keep_count NOT BETWEEN 1 AND 90 THEN
    RAISE EXCEPTION 'invalid backup settings' USING ERRCODE = 'SB057';
  END IF;
  INSERT INTO internal.workspace_backup_settings
    (workspace_id, enabled, frequency, keep_count, updated_by_user_id)
  VALUES (p_workspace_id, p_enabled, p_frequency, p_keep_count, api.current_user_id())
  ON CONFLICT (workspace_id) DO UPDATE
    SET enabled = EXCLUDED.enabled, frequency = EXCLUDED.frequency,
        keep_count = EXCLUDED.keep_count, updated_at = now(),
        updated_by_user_id = EXCLUDED.updated_by_user_id;
  PERFORM internal.emit_change_event(p_workspace_id, 'workspace_settings', p_workspace_id, 'update', NULL, NULL,
    jsonb_build_object('effect', 'backup_settings', 'enabled', p_enabled,
                       'frequency', p_frequency, 'keepCount', p_keep_count));
  RETURN jsonb_build_object('enabled', p_enabled, 'frequency', p_frequency, 'keepCount', p_keep_count);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_backup_settings(uuid, boolean, text, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_backup_settings(uuid, boolean, text, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_backup_settings(uuid, boolean, text, integer) TO authenticated;
--> statement-breakpoint

-- The server makes the archive, so this only queues a request; the server
-- picks it up within a minute and the result appears in get_backup_status.
CREATE FUNCTION api.request_backup(p_workspace_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE v_id uuid;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR NOT api.has_settings_access(p_workspace_id, 'backups', 'manage') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  IF EXISTS (SELECT 1 FROM internal.workspace_backups b
              WHERE b.workspace_id = p_workspace_id AND b.status = 'running') THEN
    RAISE EXCEPTION 'a backup is already running' USING ERRCODE = 'SB058';
  END IF;
  INSERT INTO internal.workspace_backup_requests (workspace_id, requested_by_user_id)
  VALUES (p_workspace_id, api.current_user_id())
  ON CONFLICT (workspace_id) WHERE picked_up_at IS NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('requested', true, 'alreadyWaiting', v_id IS NULL);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.request_backup(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.request_backup(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.request_backup(uuid) TO authenticated;
--> statement-breakpoint

-- Called by the server (never by a person) after a run, a settings check or a
-- target change. One notification per owner and admin for a failure or a late
-- backup; a webhook event for every kind. The actor is the person who asked,
-- or the workspace owner for a scheduled run.
CREATE FUNCTION internal.record_backup_alert(p_workspace_id uuid, p_kind text, p_message text, p_backup_id uuid DEFAULT NULL, p_actor text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_actor text;
  v_member record;
  v_title text;
BEGIN
  IF p_kind NOT IN ('failed', 'overdue', 'succeeded', 'target_changed') THEN
    RAISE EXCEPTION 'unknown backup alert kind' USING ERRCODE = '22023';
  END IF;
  v_actor := coalesce(p_actor, (SELECT m.user_id FROM api.workspace_memberships m
                                 WHERE m.workspace_id = p_workspace_id AND m.suspended_at IS NULL
                                   AND m.role IN ('owner', 'admin')
                                 ORDER BY (m.role = 'owner') DESC, m.created_at LIMIT 1));
  IF v_actor IS NOT NULL THEN
    PERFORM internal.emit_change_event_as_actor(v_actor, p_workspace_id, 'workspace_settings',
      coalesce(p_backup_id, p_workspace_id), 'update', NULL, NULL,
      jsonb_build_object('effect', 'backup_' || p_kind, 'message', left(p_message, 300)));
  END IF;
  IF p_kind IN ('failed', 'overdue') THEN
    v_title := CASE p_kind WHEN 'failed' THEN 'A backup failed' ELSE 'Backups are overdue' END;
    FOR v_member IN
      SELECT m.user_id FROM api.workspace_memberships m
       WHERE m.workspace_id = p_workspace_id AND m.suspended_at IS NULL
         AND m.role IN ('owner', 'admin')
    LOOP
      IF internal.notification_recipient_enabled(v_member.user_id, 'backup_alert') THEN
        INSERT INTO internal.notifications (workspace_id, user_id, event_type, title, body, link)
        VALUES (p_workspace_id, v_member.user_id, 'backup_alert', v_title, left(p_message, 300),
                '/settings/workspace/backups');
      END IF;
    END LOOP;
  END IF;
  INSERT INTO internal.workspace_backup_settings (workspace_id, last_alert_kind, last_alert_at)
  VALUES (p_workspace_id,
          CASE WHEN p_kind IN ('failed', 'overdue') THEN p_kind END,
          CASE WHEN p_kind IN ('failed', 'overdue') THEN now() END)
  ON CONFLICT (workspace_id) DO UPDATE
    SET last_alert_kind = CASE WHEN p_kind IN ('failed', 'overdue') THEN p_kind
                               WHEN p_kind = 'succeeded' THEN NULL
                               ELSE internal.workspace_backup_settings.last_alert_kind END,
        last_alert_at = CASE WHEN p_kind IN ('failed', 'overdue') THEN now()
                             WHEN p_kind = 'succeeded' THEN NULL
                             ELSE internal.workspace_backup_settings.last_alert_at END;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.record_backup_alert(uuid, text, text, uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.record_backup_alert(uuid, text, text, uuid, text) FROM PUBLIC;
--> statement-breakpoint

INSERT INTO api.notification_events (event_type, source, inbox_kinds, default_email, default_push)
VALUES ('backup_alert', 'notification', ARRAY[]::text[], true, true)
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('workspace.backup.settings_changed'),
  ('workspace.backup.succeeded'),
  ('workspace.backup.failed'),
  ('workspace.backup.overdue'),
  ('workspace.backup.target_changed')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('workspace.backup.succeeded'),
  ('workspace.backup.failed'),
  ('workspace.backup.overdue')
  ON CONFLICT DO NOTHING;

--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_backup_settings', '{"operation":"set_backup_settings","rpc":"set_backup_settings","label":"Change the backup schedule","description":"Sets whether the server backs the workspace up by itself, how often (`daily` or `weekly`) and how many good copies to keep (1 to 90). Needs to manage Backups and export. Returns the settings. Sends `workspace.backup.settings_changed`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_enabled","type":"boolean","required":true,"nullable":false},{"name":"p_frequency","type":"text","required":true,"nullable":false},{"name":"p_keep_count","type":"integer","required":true,"nullable":false}]}'::jsonb),
  ('request_backup', '{"operation":"request_backup","rpc":"request_backup","label":"Back up now","description":"Asks the server to make a backup now, the same archive as the schedule makes, sent to wherever backups go. The server picks the request up within a minute; read `get_backup_status` for the result. Needs to manage Backups and export. Returns `{ requested, alreadyWaiting }`. Sends `workspace.backup.succeeded` or `workspace.backup.failed` when it ends.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"}]}'::jsonb)
  ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
