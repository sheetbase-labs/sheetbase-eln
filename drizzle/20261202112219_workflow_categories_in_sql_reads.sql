-- Workflow categories in the database's own reads.
--
-- A lab can rename statuses (Backlog, Doing, Shipped), so a function that asks
-- "is this record approved?" by the word `approved` quietly misreads a lab's
-- own workflow. These functions ask the workflow instead: a status the lab's
-- own workflow names counts by its category, and a status it does not name (the
-- built-in workflows, or an older record) keeps counting by the words it
-- always used, so a lab that wrote no workflow sees no change.
--
-- Two more pieces keep a record inside its workflow: a new record starts in
-- the workflow's first status, and the series, portal, reminder and report
-- reads below follow categories.

-- Whether a record's status is in one of the categories. A lab's own workflow decides by category when it names the status; otherwise the built-in words decide, exactly as before. Mirrors `statusIsIn` in src/lib/workflow-words.ts.
CREATE FUNCTION internal.status_is(p_workspace_id uuid, p_kind text, p_status text, p_categories text[], p_built_in text[]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(
    (SELECT s.category = ANY (p_categories)
       FROM api.record_workflow_statuses s
       JOIN api.record_workflows w ON w.id = s.workflow_id
      WHERE internal.record_kind_has_workflow(p_kind)
        AND w.workspace_id = p_workspace_id AND s.key = p_status
        AND (w.kind = p_kind OR (w.kind IS NULL AND NOT EXISTS (
              SELECT 1 FROM api.record_workflows k WHERE k.workspace_id = p_workspace_id AND k.kind = p_kind)))
      LIMIT 1),
    p_status = ANY (p_built_in),
    false)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.status_is(uuid, text, text, text[], text[]) OWNER TO migrator;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.status_is(uuid, text, text, text[], text[]) TO authenticated, api_client;
--> statement-breakpoint
-- A new record starts in the first status of the workflow its kind follows, when that workflow is the lab's own and does not use the built-in "draft" or "requested". Every way of making a record (the app, the API, imports, templates, requests) goes through the table, so one trigger covers them all.
CREATE FUNCTION internal.trg_record_starts_in_workflow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_initial text;
BEGIN
  IF NOT internal.record_kind_has_workflow(NEW.kind) THEN
    RETURN NEW;
  END IF;
  -- Only a status that means "not started" and that the lab's workflow does not
  -- name is replaced; a record created in another status is left as it is.
  IF internal.builtin_status_category(NEW.status) IS DISTINCT FROM 'not_started' THEN
    RETURN NEW;
  END IF;
  SELECT s.key INTO v_initial
    FROM api.record_workflow_statuses s
    JOIN api.record_workflows w ON w.id = s.workflow_id
   WHERE w.workspace_id = NEW.workspace_id
     AND (w.kind = NEW.kind OR (w.kind IS NULL AND NOT EXISTS (
           SELECT 1 FROM api.record_workflows k WHERE k.workspace_id = NEW.workspace_id AND k.kind = NEW.kind)))
   ORDER BY (w.kind IS NULL), s.is_initial DESC, s.position
   LIMIT 1;
  IF v_initial IS NULL OR EXISTS (
       SELECT 1 FROM api.record_workflow_statuses s
         JOIN api.record_workflows w ON w.id = s.workflow_id
        WHERE w.workspace_id = NEW.workspace_id AND s.key = NEW.status
          AND (w.kind = NEW.kind OR (w.kind IS NULL AND NOT EXISTS (
                SELECT 1 FROM api.record_workflows k WHERE k.workspace_id = NEW.workspace_id AND k.kind = NEW.kind)))) THEN
    RETURN NEW;
  END IF;
  NEW.status := v_initial;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.trg_record_starts_in_workflow() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER record_starts_in_workflow BEFORE INSERT ON api.records
    FOR EACH ROW EXECUTE FUNCTION internal.trg_record_starts_in_workflow();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.client_portal_preview_records(p_client_id uuid)
 RETURNS TABLE(record_id uuid, identifier text, title text, kind text, status text, project_id uuid, shared_at timestamp with time zone, approved_at timestamp with time zone, approved_by_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM api.clients c
     WHERE c.id = p_client_id
       AND c.workspace_id = api.current_workspace_id()
       AND api.is_workspace_writer(c.workspace_id)
  ) THEN
    RAISE EXCEPTION 'Client denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT r.id, r.identifier, r.title, r.kind, r.status,
         coalesce(s.project_id, r.project_id),
         coalesce(s.shared_at, r.updated_at),
         sig.signed_at, sig.signer_name
    FROM api.records r
    JOIN api.projects p ON p.id = r.project_id
    LEFT JOIN api.client_portal_shares s
      ON s.record_id = r.id AND s.client_id = p_client_id
    LEFT JOIN LATERAL (
      SELECT sg.signed_at, sg.signer_name
        FROM api.signatures sg
        JOIN api.revisions rev ON rev.id = sg.revision_id
       WHERE sg.record_id = r.id AND sg.workspace_id = r.workspace_id
         AND rev.record_id = r.id AND rev.workspace_id = r.workspace_id
         AND sg.signature_meaning IN ('approve-for-record', 'reviewed-and-approved')
         AND (r.locked_by_revision_id IS NULL OR sg.revision_id = r.locked_by_revision_id)
       ORDER BY sg.signed_at DESC, sg.id DESC
       LIMIT 1
    ) sig ON true
   WHERE p.client_id = p_client_id
     AND p.workspace_id = api.current_workspace_id()
     AND r.deleted_at IS NULL
     AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['approved'])
     AND (s.id IS NOT NULL OR p.auto_share_to_client)
   ORDER BY coalesce(s.shared_at, r.updated_at) DESC;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.client_portal_records()
 RETURNS TABLE(record_id uuid, identifier text, title text, kind text, status text, project_id uuid, shared_at timestamp with time zone, approved_at timestamp with time zone, approved_by_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT r.id, r.identifier, r.title, r.kind, r.status,
         coalesce(s.project_id, r.project_id),
         coalesce(s.shared_at, r.updated_at),
         sig.signed_at, sig.signer_name
    FROM api.records r
    JOIN api.projects p ON p.id = r.project_id
    LEFT JOIN api.client_portal_shares s
      ON s.record_id = r.id AND s.client_id = api.current_client_id()
    LEFT JOIN LATERAL (
      SELECT sg.signed_at, sg.signer_name
        FROM api.signatures sg
        JOIN api.revisions rev ON rev.id = sg.revision_id
       WHERE sg.record_id = r.id AND sg.workspace_id = r.workspace_id
         AND rev.record_id = r.id AND rev.workspace_id = r.workspace_id
         AND sg.signature_meaning IN ('approve-for-record', 'reviewed-and-approved')
         AND (r.locked_by_revision_id IS NULL OR sg.revision_id = r.locked_by_revision_id)
       ORDER BY sg.signed_at DESC, sg.id DESC
       LIMIT 1
    ) sig ON true
   WHERE p.client_id = api.current_client_id()
     AND p.workspace_id = api.current_workspace_id()
     AND internal.can_portal_project(p.id)
     AND r.deleted_at IS NULL
     AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['approved'])
     AND (s.id IS NOT NULL OR p.auto_share_to_client)
   ORDER BY coalesce(s.shared_at, r.updated_at) DESC
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.client_portal_reports()
 RETURNS TABLE(record_id uuid, identifier text, title text, covers text, shared_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT r.id, r.identifier, r.title,
         (SELECT string_agg(x.label, ', ' ORDER BY x.label)
            FROM (
              SELECT DISTINCT
                     (coalesce(rec.identifier, rs.source_ref->>'recordIdentifier') ||
                      CASE WHEN rev.id IS NOT NULL
                           THEN ' v' || rev.structure_version::text ELSE '' END) AS label
                FROM api.report_sections rs
                LEFT JOIN api.revisions rev ON rev.id = rs.source_revision_id
                LEFT JOIN api.records rec ON rec.id = rev.record_id
               WHERE rs.report_id = d.id
                 AND coalesce(rec.identifier, rs.source_ref->>'recordIdentifier') IS NOT NULL
            ) x),
         coalesce(s.shared_at, r.updated_at)
    FROM api.records r
    JOIN api.projects p ON p.id = r.project_id
    JOIN api.report_definitions d ON d.record_id = r.id
    LEFT JOIN api.client_portal_shares s
      ON s.record_id = r.id AND s.client_id = api.current_client_id()
   WHERE p.client_id = api.current_client_id()
     AND p.workspace_id = api.current_workspace_id() AND internal.can_portal_project(p.id)
     AND r.deleted_at IS NULL
     AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['approved'])
     AND (s.id IS NOT NULL OR p.auto_share_to_client)
   ORDER BY coalesce(s.shared_at, r.updated_at) DESC
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.client_portal_record_document(p_record_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH visible AS (
    SELECT r.*, p.title AS project_title, d.id AS report_id
      FROM api.records r
      JOIN api.projects p ON p.id = r.project_id
      LEFT JOIN api.report_definitions d ON d.record_id = r.id
      LEFT JOIN api.client_portal_shares s
        ON s.record_id = r.id AND s.client_id = api.current_client_id()
     WHERE r.id = p_record_id
       AND r.deleted_at IS NULL
       AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['approved'])
       AND p.client_id = api.current_client_id()
       AND p.workspace_id = api.current_workspace_id()
       AND internal.can_portal_project(p.id)
       AND (s.id IS NOT NULL OR p.auto_share_to_client)
  ), sig AS (
    SELECT sg.*
      FROM visible v
      JOIN api.signatures sg ON sg.record_id = v.id AND sg.workspace_id = v.workspace_id
      JOIN api.revisions rev ON rev.id = sg.revision_id
        AND rev.record_id = v.id AND rev.workspace_id = v.workspace_id
     WHERE sg.signature_meaning IN ('approve-for-record', 'reviewed-and-approved')
       AND (v.locked_by_revision_id IS NULL OR sg.revision_id = v.locked_by_revision_id)
     ORDER BY sg.signed_at DESC, sg.id DESC
     LIMIT 1
  )
  SELECT jsonb_build_object(
    'recordId', v.id,
    'identifier', coalesce(rev.metadata_snapshot->>'identifier', v.identifier),
    'title', coalesce(rev.metadata_snapshot->>'title', v.title),
    'kind', v.kind, 'projectTitle', v.project_title,
    'approvedAt', sig.signed_at, 'approvedByName', sig.signer_name,
    'signatureMeaning', sig.signature_meaning,
    'integrityDigest', sig.revision_integrity_digest,
    'verificationCode',
      CASE WHEN sig.revision_integrity_digest IS NOT NULL
           THEN upper(substr(sig.revision_integrity_digest, 1, 4)) || '-' ||
                upper(substr(sig.revision_integrity_digest, 5, 4)) END,
    'revisionId', rev.id,
    'revisionStructureVersion', rev.structure_version,
    'blockSnapshot', rev.block_snapshot,
    'scientificTables', coalesce(rev.canonical_snapshot->'scientificTables', '[]'::jsonb),
    'sheetEvidence', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'blockId', e.block_id, 'instanceId', e.instance_id,
        'instanceRevision', e.instance_revision,
        'sourceDefinitionVersionId', e.source_definition_version_id,
        'instanceState', e.instance_state, 'datasetBindings', e.dataset_versions,
        'composedGrid', e.composed_grid
      ) ORDER BY e.block_id)
      FROM api.revision_sheet_evidence e
      WHERE e.revision_id = rev.id
    ), '[]'::jsonb),
    'signatures', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', evidence.id, 'revisionId', evidence.revision_id,
        'signerName', evidence.signer_name, 'signedAt', evidence.signed_at,
        'signatureMeaning', evidence.signature_meaning,
        'integrityDigest', evidence.revision_integrity_digest
      ) ORDER BY evidence.signed_at, evidence.id)
      FROM api.signatures evidence
      WHERE evidence.revision_id = rev.id AND evidence.record_id = v.id
        AND evidence.workspace_id = v.workspace_id
    ), '[]'::jsonb),
    'reportSections', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'title', rs.title, 'description', rs.description, 'payload', rs.frozen_payload
      ) ORDER BY rs.position)
      FROM api.report_sections rs WHERE rs.report_id = v.report_id
    ), '[]'::jsonb)
  )
    FROM visible v
    LEFT JOIN sig ON true
    LEFT JOIN api.revisions rev ON rev.id = sig.revision_id
$function$;
--> statement-breakpoint
-- Only a finished (approved) record reaches a client, whatever the lab calls the finished status.
CREATE OR REPLACE FUNCTION api.share_record_with_client(p_client_id uuid, p_record_id uuid)
 RETURNS api.client_portal_shares
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  c api.clients;
  r api.records;
  v api.client_portal_shares;
BEGIN IF api.has_capability(api.current_workspace_id(), 'work.client_sharing') IS NOT TRUE THEN RAISE EXCEPTION 'not permitted: needs work.client_sharing' USING ERRCODE = '42501'; END IF; -- capability-guard
 IF p_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_record_id,'manage'); END IF;
  SELECT * INTO c FROM api.clients
    WHERE id = p_client_id
      AND workspace_id = api.current_workspace_id()
      AND api.is_workspace_writer(workspace_id);
  IF c.id IS NULL THEN
    RAISE EXCEPTION 'Client denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM api.records
    WHERE id = p_record_id
      AND workspace_id = c.workspace_id
      AND deleted_at IS NULL;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'Record denied' USING ERRCODE = '42501';
  END IF;
  IF NOT internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['approved']) THEN
    RAISE EXCEPTION 'only approved records can be shared to a client portal'
      USING ERRCODE = '22023';
  END IF;
  IF r.project_id IS NULL THEN
    RAISE EXCEPTION 'a shared record needs a project' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.projects p
                  WHERE p.id = r.project_id AND p.client_id = c.id) THEN
    RAISE EXCEPTION 'a record can only be shared with the client its project belongs to'
      USING ERRCODE = '22023';
  END IF;
  INSERT INTO api.client_portal_shares(
    workspace_id, client_id, project_id, record_id, shared_by_user_id
  ) VALUES (
    c.workspace_id, c.id, r.project_id, r.id, api.current_user_id()
  )
  ON CONFLICT (client_id, record_id) DO UPDATE
    SET shared_at = now(), shared_by_user_id = api.current_user_id()
  RETURNING * INTO v;
  INSERT INTO api.project_access(workspace_id, project_id, user_id, can_view, can_edit, can_review, client_portal, can_manage, granted_by_user_id)
  SELECT v.workspace_id, v.project_id, m.user_id, false, false, false, true, false, api.current_user_id()
    FROM api.workspace_memberships m
   WHERE m.workspace_id = v.workspace_id
     AND m.suspended_at IS NULL
     AND m.role = 'client_viewer'
     AND m.client_id = v.client_id
  ON CONFLICT (workspace_id, project_id, user_id)
  DO UPDATE SET client_portal = true, updated_at = now();
  RETURN v;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.dataset_list_summary(p_project_id uuid DEFAULT NULL::uuid, p_include_archived boolean DEFAULT true, p_limit integer DEFAULT NULL::integer, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, display_id text, name text, model text, project_id uuid, created_by_user_id text, row_count bigint, issue_count bigint, updated_at timestamp with time zone, archived_at timestamp with time zone, experiment_display_id text, out_of_range_count bigint, missing_unit_count bigint, missing_unit_fields text[], review_state text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'api'
AS $function$
  SELECT d.id, d.display_id, d.name,
    -- The design's Model column carries the schema version ("ViCell v2").
    sd.name || ' v' || sv.version,
    d.primary_project_id,
    d.created_by_user_id,
    (SELECT count(*) FROM api.dataset_rows r WHERE r.dataset_id = d.id),
    (SELECT count(*) FROM api.dataset_value_flags f
      WHERE f.dataset_id = d.id AND f.cleared_at IS NULL),
    d.updated_at, d.archived_at,
    exp.identifier,
    -- One row per out-of-range value, not per flag: a person's manual flag on a
    -- value the system rule already flagged is a second flag on the same value.
    (SELECT count(DISTINCT (f.row_id, f.field_id)) FROM api.dataset_value_flags f
      WHERE f.dataset_id = d.id AND f.cleared_at IS NULL
        AND f.kind = 'out_of_range'),
    -- One row per column with a missing unit, matching `missing_unit_fields`.
    (SELECT count(DISTINCT f.field_id) FROM api.dataset_value_flags f
      WHERE f.dataset_id = d.id AND f.cleared_at IS NULL
        AND f.kind = 'missing_unit'),
    (SELECT array_agg(DISTINCT fv.label ORDER BY fv.label)
       FROM api.dataset_value_flags f
       JOIN api.dataset_schema_version_fields fv
         ON fv.schema_version_id = d.schema_version_id
        AND fv.field_id = f.field_id
      WHERE f.dataset_id = d.id AND f.cleared_at IS NULL
        AND f.kind = 'missing_unit'),
    CASE
      WHEN internal.status_is(exp.workspace_id, exp.kind, exp.status, ARRAY['done'], ARRAY['approved']) THEN 'locked'
      WHEN internal.status_is(exp.workspace_id, exp.kind, exp.status, ARRAY['in_review'], ARRAY['in_review']) AND exp.locked_at IS NULL THEN 'in_review'
      ELSE NULL
    END
  FROM api.datasets d
  LEFT JOIN api.dataset_schema_versions sv ON sv.id = d.schema_version_id
  LEFT JOIN api.dataset_schema_definitions sd ON sd.id = sv.schema_id
  LEFT JOIN LATERAL (
    SELECT r.identifier, r.status, r.locked_at, r.workspace_id, r.kind
      FROM api.record_links l
      JOIN api.records r ON r.id = l.source_record_id
     WHERE l.target_kind = 'dataset'
       AND l.link_type = 'dataset'
       AND l.target_identifier = d.display_id
     ORDER BY r.created_at
     LIMIT 1
  ) exp ON true
  WHERE (p_project_id IS NULL OR d.primary_project_id = p_project_id)
    AND (p_include_archived OR d.archived_at IS NULL)
  ORDER BY d.updated_at DESC, d.id
  LIMIT p_limit OFFSET coalesce(p_offset, 0)
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.series_rollup(p_series_record_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH ws AS (
    SELECT workspace_id FROM api.records WHERE id = p_series_record_id
  ), m AS (
    SELECT * FROM api.series_members(p_series_record_id)
  ), nxt AS (
    SELECT member_record_id, identifier, title, coalesce(planned_on, planned_end) AS due_on
      FROM m
     WHERE NOT internal.status_is((SELECT workspace_id FROM ws), 'experiment', status, ARRAY['in_review', 'done', 'cancelled'], ARRAY['approved', 'in_review', 'rejected', 'archived', 'cancelled'])
     ORDER BY member_number
     LIMIT 1
  )
  SELECT jsonb_build_object(
    'series_record_id', p_series_record_id,
    'total', (SELECT count(*) FROM m),
    'approved', (SELECT count(*) FROM m WHERE internal.status_is((SELECT workspace_id FROM ws), 'experiment', status, ARRAY['done'], ARRAY['approved'])),
    'in_review', (SELECT count(*) FROM m WHERE internal.status_is((SELECT workspace_id FROM ws), 'experiment', status, ARRAY['in_review'], ARRAY['in_review'])),
    'in_progress', (SELECT count(*) FROM m WHERE internal.status_is((SELECT workspace_id FROM ws), 'experiment', status, ARRAY['active'], ARRAY['in_progress'])),
    'samples', (SELECT count(DISTINCT l.target_identifier)
                  FROM api.record_links l
                 WHERE l.link_type = 'sample'
                   AND l.source_record_id IN (SELECT member_record_id FROM m)),
    'first_day', (SELECT min(planned_on) FROM m),
    'last_day', (SELECT max(coalesce(planned_on, planned_end)) FROM m),
    'next', (SELECT jsonb_build_object('record_id', member_record_id, 'identifier', identifier,
                                       'title', title, 'due_on', due_on) FROM nxt));
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.parts_in_range(p_from date, p_to date)
 RETURNS TABLE(part_id uuid, record_id uuid, identifier text, record_title text, part_number integer, title text, day_offset integer, due_on date, assignee_user_id text, status text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH numbered AS (
    SELECT p.*, row_number() OVER (PARTITION BY p.record_id ORDER BY p."position", p.id)::integer AS n,
           min(CASE WHEN NOT (p.completed_at IS NOT NULL AND (NOT p.requires_sign_off OR p.signed_off_at IS NOT NULL)) THEN p."position" END) OVER (PARTITION BY p.record_id) AS current_position
      FROM api.experiment_parts p
  )
  SELECT p.id, p.record_id, r.identifier, r.title, p.n, p.title, p.day_offset,
         (r.created_at::date + p.day_offset),
         p.assignee_user_id,
         CASE WHEN p.completed_at IS NOT NULL AND (NOT p.requires_sign_off OR p.signed_off_at IS NOT NULL) THEN 'done'
              WHEN p."position" = p.current_position THEN 'now'
              ELSE 'later' END
    FROM numbered p
    JOIN api.records r ON r.id = p.record_id
   WHERE r.deleted_at IS NULL AND r.archived_at IS NULL
     AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active'], ARRAY['in_progress', 'returned'])
     AND (r.created_at::date + p.day_offset) >= p_from
     AND (r.created_at::date + p.day_offset) < p_to
   ORDER BY (r.created_at::date + p.day_offset), r.identifier, p.n
   LIMIT 500;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.sweep_part_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_row record;
  v_recipient text;
  v_count integer := 0;
BEGIN
  FOR v_row IN
    SELECT p.id, p.title, p.assignee_user_id, p.record_id, r.workspace_id, r.project_id,
           r.title AS record_title, r.created_by_user_id,
           (SELECT count(*) FROM api.experiment_parts x
             WHERE x.record_id = p.record_id AND (x."position", x.id) <= (p."position", p.id))::integer AS part_number
      FROM api.experiment_parts p
      JOIN api.records r ON r.id = p.record_id
     WHERE p.reminded_at IS NULL AND p.completed_at IS NULL
       AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active'], ARRAY['in_progress', 'returned'])
       AND (r.created_at::date + p.day_offset) <= current_date
     ORDER BY p.id
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    UPDATE api.experiment_parts SET reminded_at = now() WHERE id = v_row.id;
    v_recipient := coalesce(v_row.assignee_user_id, v_row.created_by_user_id);
    IF v_recipient IS NOT NULL AND internal.notification_recipient_enabled(v_recipient, 'part_reminder') THEN
      INSERT INTO internal.notifications
        (workspace_id, user_id, event_type, title, body, record_id, project_id)
      VALUES (v_row.workspace_id, v_recipient, 'part_reminder',
              'Part ' || v_row.part_number || ' is today: ' || v_row.title,
              v_row.record_title, v_row.record_id, v_row.project_id);
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.lab_watcher_candidates(p_watcher api.lab_watchers)
 RETURNS TABLE(object_kind text, object_id uuid, project_id uuid, title text, summary text, suggested jsonb, dedupe_key text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_days integer := coalesce(nullif(p_watcher.params->>'days', '')::integer, 30);
  v_sigma numeric := coalesce(nullif(p_watcher.params->>'sigma', '')::numeric, 3);
BEGIN
  IF p_watcher.kind = 'stock_expiring' THEN
    RETURN QUERY
    SELECT 'record'::text, r.id, r.project_id, (r.identifier || ' ' || r.title)::text,
           ('Lot ' || coalesce(r.properties->>'lot', '(no lot)') || ' expires on ' || (r.properties->>'expiry')
            || ' and nothing is planned for it.')::text,
           jsonb_build_object('kind', 'lab_action', 'label', 'Order a replacement',
                              'action', 'request_reagent_order',
                              'arguments', jsonb_build_object('p_material_record_id', r.id, 'p_quantity', 1)),
           ('expiring:' || r.id || ':' || (r.properties->>'expiry'))::text
      FROM api.records r
     WHERE r.workspace_id = p_watcher.workspace_id
       AND r.kind = 'material' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND (p_watcher.project_id IS NULL OR r.project_id = p_watcher.project_id)
       AND coalesce(r.status, '') NOT IN ('quarantined', 'expired', 'consumed', 'depleted')
       AND CASE WHEN (r.properties->>'expiry') ~ '^\d{4}-\d{2}-\d{2}$'
                THEN (r.properties->>'expiry')::date END <= current_date + v_days
       AND NOT EXISTS (SELECT 1 FROM api.reagent_orders o
                        WHERE o.material_record_id = r.id AND o.status NOT IN ('received', 'cancelled'))
       AND NOT EXISTS (SELECT 1 FROM api.sample_reservations s
                        WHERE s.sample_record_id = r.id AND s.state = 'active');
  ELSIF p_watcher.kind = 'stock_low' THEN
    RETURN QUERY
    SELECT 'record'::text, r.id, r.project_id, (r.identifier || ' ' || r.title)::text,
           ('Only ' || (r.properties->>'quantity') || ' ' || coalesce(r.properties->>'unit', '')
            || ' left, at or below the low-stock level of ' || (r.properties->>'low_stock_threshold') || '. No order is open.')::text,
           jsonb_build_object('kind', 'lab_action', 'label', 'Request more',
                              'action', 'request_reagent_order',
                              'arguments', jsonb_build_object('p_material_record_id', r.id, 'p_quantity', 1)),
           ('low:' || r.id)::text
      FROM api.records r
     WHERE r.workspace_id = p_watcher.workspace_id
       AND r.kind = 'material' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND (p_watcher.project_id IS NULL OR r.project_id = p_watcher.project_id)
       AND coalesce(r.status, '') NOT IN ('quarantined', 'expired', 'consumed')
       AND (r.properties->>'quantity') ~ '^[0-9]+(\.[0-9]+)?$'
       AND (r.properties->>'low_stock_threshold') ~ '^[0-9]+(\.[0-9]+)?$'
       AND (r.properties->>'quantity')::numeric <= (r.properties->>'low_stock_threshold')::numeric
       AND NOT EXISTS (SELECT 1 FROM api.reagent_orders o
                        WHERE o.material_record_id = r.id AND o.status NOT IN ('received', 'cancelled'));
  ELSIF p_watcher.kind = 'work_overdue' THEN
    RETURN QUERY
    SELECT 'record'::text, r.id, r.project_id, (r.identifier || ' ' || r.title)::text,
           ('Planned to finish on ' || to_char(d.due, 'YYYY-MM-DD') || ' (' || (current_date - d.due)
            || CASE WHEN current_date - d.due = 1 THEN ' day' ELSE ' days' END || ' ago) and still open.')::text,
           NULL::jsonb,
           ('overdue:' || r.id || ':' || to_char(d.due, 'YYYY-MM-DD'))::text
      FROM api.records r
      JOIN LATERAL (
        SELECT least(r.planned_end, m.planned_on) AS due
          FROM (SELECT 1) one
          LEFT JOIN api.experiment_series_members m ON m.member_record_id = r.id
         WHERE r.planned_end IS NOT NULL OR m.planned_on IS NOT NULL) d ON d.due IS NOT NULL
     WHERE r.workspace_id = p_watcher.workspace_id
       AND r.kind = 'experiment' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND (p_watcher.project_id IS NULL OR r.project_id = p_watcher.project_id)
       AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['not_started', 'active'], ARRAY['planned', 'draft', 'in_progress'])
       AND d.due < current_date;
  ELSIF p_watcher.kind = 'data_missing' THEN
    RETURN QUERY
    SELECT 'record'::text, r.id, r.project_id, (r.identifier || ' ' || r.title)::text,
           'Every step is ticked off, but no results, tables or sheets are recorded yet. Add the data before sending it for review.'::text,
           NULL::jsonb,
           ('missing:' || r.id)::text
      FROM api.records r
     WHERE r.workspace_id = p_watcher.workspace_id
       AND r.kind = 'experiment' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND (p_watcher.project_id IS NULL OR r.project_id = p_watcher.project_id)
       AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active'], ARRAY['in_progress'])
       AND EXISTS (SELECT 1 FROM api.blocks b WHERE b.record_id = r.id AND b.type = 'procedure_step')
       AND NOT EXISTS (SELECT 1 FROM api.blocks b WHERE b.record_id = r.id AND b.type = 'procedure_step'
                          AND coalesce(b.payload->>'completed', 'false') <> 'true')
       AND NOT EXISTS (SELECT 1 FROM api.blocks b WHERE b.record_id = r.id AND b.type IN ('metric', 'sheet'));
  ELSIF p_watcher.kind = 'results_off' THEN
    RETURN QUERY
    WITH history AS (
      SELECT m.sample_record_id, m.name, m.unit, m.value, m.measured_at, m.id,
             avg(m.value) OVER w AS mean, stddev_samp(m.value) OVER w AS sd, count(*) OVER w AS n
        FROM api.sample_measurements m
        JOIN api.records s ON s.id = m.sample_record_id
       WHERE m.workspace_id = p_watcher.workspace_id
         AND (p_watcher.project_id IS NULL OR s.project_id = p_watcher.project_id)
      WINDOW w AS (PARTITION BY m.name, coalesce(m.unit, '')
                   ORDER BY m.measured_at, m.id ROWS BETWEEN 50 PRECEDING AND 1 PRECEDING)
    )
    SELECT 'record'::text, h.sample_record_id, s.project_id,
           (s.identifier || ' ' || s.title)::text,
           (h.name || ' of ' || trim_scale(h.value) || coalesce(' ' || h.unit, '') || ' is '
            || round(abs(h.value - h.mean) / h.sd, 1) || ' standard deviations '
            || CASE WHEN h.value > h.mean THEN 'above' ELSE 'below' END
            || ' the usual ' || round(h.mean, 3) || ' (from ' || h.n || ' earlier readings).')::text,
           NULL::jsonb,
           ('off:' || h.id)::text
      FROM history h
      JOIN api.records s ON s.id = h.sample_record_id
     WHERE h.n >= 5 AND h.sd > 0
       AND h.measured_at >= now() - interval '14 days'
       AND abs(h.value - h.mean) / h.sd >= v_sigma;
  END IF;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.migrate_open_experiments_to_model_version(p_model_id uuid, p_version_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_version api.record_model_versions;
  v_model api.record_models;
  v_record api.records;
  v_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  SELECT * INTO v_version FROM api.record_model_versions WHERE id = p_version_id;
  IF v_version.id IS NULL
     OR v_version.workspace_id IS DISTINCT FROM api.current_workspace_id()
     OR v_version.lifecycle <> 'published' THEN
    RAISE EXCEPTION 'published Record Model version not found' USING ERRCODE = '42501';
  END IF;
  IF v_version.model_id IS DISTINCT FROM p_model_id THEN
    RAISE EXCEPTION 'version does not belong to the Record model' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_model FROM api.record_models WHERE id = p_model_id;
  PERFORM api.require_capability(v_model.workspace_id, 'schema.edit');
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'a migration reason is required' USING ERRCODE = '22023';
  END IF;

  FOR v_record IN
    SELECT r.*
      FROM api.records r
      JOIN api.record_model_versions mv ON mv.id = r.model_version_id
     WHERE r.workspace_id = v_model.workspace_id
       AND r.kind = v_model.key
       AND mv.model_id = p_model_id
       AND r.model_version_id IS DISTINCT FROM p_version_id
       AND r.archived_at IS NULL
       AND r.deleted_at IS NULL AND r.locked_at IS NULL
       AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['not_started', 'active', 'in_review'], ARRAY['draft', 'planned', 'in_progress', 'on_hold', 'in_review'])
     ORDER BY r.created_at
  LOOP
    PERFORM api.upgrade_record_model_record(
      v_record.id, p_version_id, v_record.metadata_version, p_reason
    );
    v_ids := v_ids || v_record.id;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'migrated', coalesce(array_length(v_ids, 1), 0),
    'recordIds', to_jsonb(v_ids)
  );
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.record_model_version_usage(p_model_id uuid)
 RETURNS TABLE(version_id uuid, record_count integer, created_record_count integer, upgraded_record_count integer, migratable_record_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT v.id, count(r.id)::int,
    count(r.id) FILTER (WHERE NOT EXISTS(SELECT 1 FROM api.record_model_version_upgrades u WHERE u.record_id=r.id AND u.to_version_id=v.id))::int,
    count(r.id) FILTER (WHERE EXISTS(SELECT 1 FROM api.record_model_version_upgrades u WHERE u.record_id=r.id AND u.to_version_id=v.id))::int,
    count(r.id) FILTER (WHERE r.archived_at IS NULL AND r.deleted_at IS NULL AND r.locked_at IS NULL
      AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['not_started', 'active', 'in_review'], ARRAY['draft', 'planned', 'in_progress', 'on_hold', 'in_review']))::int
  FROM api.record_model_versions v LEFT JOIN api.records r ON r.model_version_id=v.id
  WHERE v.model_id=p_model_id AND v.workspace_id=api.current_workspace_id() AND api.is_workspace_member(v.workspace_id)
  GROUP BY v.id ORDER BY v.version DESC
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.report_project_status(p_workspace_id uuid, p_project_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(project_id uuid, project_title text, project_display_id text, project_status text, drafts integer, in_progress integer, on_hold integer, in_review integer, overdue integer, completed_in_period integer, started_in_period integer, open_orders integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT p.id, p.title, p.display_id, p.status,
         count(*) FILTER (WHERE internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['not_started'], ARRAY['draft', 'planned']))::int,
         count(*) FILTER (WHERE internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active'], ARRAY['in_progress']) AND r.status <> 'on_hold')::int,
         count(*) FILTER (WHERE r.status = 'on_hold' AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active'], ARRAY['on_hold']))::int,
         count(*) FILTER (WHERE internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['in_review'], ARRAY['in_review']))::int,
         count(*) FILTER (WHERE r.planned_end < (p_to AT TIME ZONE 'UTC')::date
                            AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['not_started', 'active'], ARRAY['draft', 'planned', 'in_progress', 'on_hold']))::int,
         count(*) FILTER (WHERE internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['done'], ARRAY['completed']) AND r.updated_at >= p_from AND r.updated_at < p_to)::int,
         count(*) FILTER (WHERE r.created_at >= p_from AND r.created_at < p_to)::int,
         (SELECT count(*)::int FROM api.reagent_orders o
           WHERE o.project_id = p.id AND o.status IN ('requested', 'ordered'))
    FROM api.projects p
    LEFT JOIN api.records r
           ON r.project_id = p.id AND r.kind = 'experiment'
          AND r.deleted_at IS NULL AND r.archived_at IS NULL
   WHERE p.workspace_id = p_workspace_id
     AND p.archived_at IS NULL
     AND p.status <> 'archived'
     AND (p_project_id IS NULL OR p.id = p_project_id)
   GROUP BY p.id
   ORDER BY p.title
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.ai_record_blocker(p_record api.records)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_record.locked_at IS NOT NULL THEN
    RETURN 'It is locked.';
  END IF;
  IF EXISTS (SELECT 1 FROM api.signatures g WHERE g.record_id = p_record.id) THEN
    RETURN 'It has been signed.';
  END IF;
  IF EXISTS (SELECT 1 FROM api.review_submissions r WHERE r.record_id = p_record.id) THEN
    RETURN 'It has been submitted for review.';
  END IF;
  IF internal.status_is(p_record.workspace_id, p_record.kind, p_record.status, ARRAY['in_review', 'done'], ARRAY['in_review', 'approved', 'returned']) THEN
    RETURN 'It has been through review.';
  END IF;
  RETURN NULL;
END $function$;
--> statement-breakpoint
-- An experiment that has not started is private to its author and the admins. With a lab's own workflow that is its not-started category, not the word draft.
ALTER POLICY records_draft_experiment_private ON api.records
    USING ((NOT ((kind = 'experiment'::text) AND internal.status_is(workspace_id, kind, status, ARRAY['not_started'], ARRAY['draft'])))
           OR (created_by_user_id = api.current_user_id())
           OR api.has_capability(workspace_id, 'workspace.admin'::text));
--> statement-breakpoint
