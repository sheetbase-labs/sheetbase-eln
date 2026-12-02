-- Requests and reports follow a lab's own workflow.
--
-- A request is accepted, declined or completed by the people who handle it,
-- and a report's status is saved with its title and sections. Both wrote the
-- built-in words (`accepted`, `approved`) straight into the record, so a lab
-- whose workflow calls those states something else could not use either, and
-- a lab whose workflow needs review could finish a report around it. When the
-- lab has written its own workflow, a decision moves the request to the first
-- status of its category (accepted: active, declined: cancelled, completed:
-- done) and a report's new status goes through the same rules as every other
-- move. Without a workflow of its own nothing changes.

CREATE OR REPLACE FUNCTION api.decide_request(p_record_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS api.records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_user text := api.current_user_id();
  v_record api.records;
  v_requester text;
  v_workflow jsonb;
  v_target text := p_decision;
  v_category text;
BEGIN
  IF v_workspace_id IS NULL OR api.has_capability(v_workspace_id, 'work.records') IS NOT TRUE THEN
    RAISE EXCEPTION 'not permitted: needs work.records' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('accepted', 'declined', 'completed') THEN
    RAISE EXCEPTION 'a request is accepted, declined or completed' USING ERRCODE = '22023';
  END IF;
  SELECT r.* INTO v_record FROM api.records r
   WHERE r.id = p_record_id AND r.workspace_id = v_workspace_id AND r.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM api.request_forms f WHERE f.workspace_id = r.workspace_id AND f.model_key = r.kind)
   FOR UPDATE;
  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'request not found' USING ERRCODE = 'SB036';
  END IF;
  IF NOT internal.is_request_handler(v_workspace_id, v_record.kind, v_user) THEN
    RAISE EXCEPTION 'only the people who handle these requests can decide them' USING ERRCODE = '42501';
  END IF;
  v_workflow := internal.resolve_record_workflow(v_workspace_id, v_record.kind);
  IF v_workflow ->> 'source' = 'built_in' THEN
    IF v_record.status NOT IN ('requested', 'accepted')
       OR (v_record.status = 'accepted' AND p_decision = 'accepted') THEN
      RAISE EXCEPTION 'this request is already %', v_record.status USING ERRCODE = '22023';
    END IF;
  ELSE
    -- The lab's own workflow: a request is open until it is done or cancelled,
    -- and a decision moves it to the first status of its category.
    IF NOT internal.status_is(v_workspace_id, v_record.kind, v_record.status, ARRAY['not_started', 'active', 'in_review'], ARRAY['requested', 'accepted'])
       OR (p_decision = 'accepted' AND NOT internal.status_is(v_workspace_id, v_record.kind, v_record.status, ARRAY['not_started'], ARRAY['requested'])) THEN
      RAISE EXCEPTION 'this request is already %', v_record.status USING ERRCODE = '22023';
    END IF;
    v_category := CASE p_decision WHEN 'accepted' THEN 'active' WHEN 'declined' THEN 'cancelled' ELSE 'done' END;
    IF v_category = 'done' AND (v_workflow ->> 'needsReview')::boolean THEN
      RAISE EXCEPTION 'this workflow finishes records through review; send the record for review' USING ERRCODE = 'SB116';
    END IF;
    SELECT s ->> 'key' INTO v_target
      FROM jsonb_array_elements(v_workflow -> 'statuses') s
     WHERE s ->> 'category' = v_category AND s ->> 'setBy' IS NULL
     ORDER BY (s ->> 'position')::int
     LIMIT 1;
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'this request''s workflow has no % status to move it to', replace(v_category, '_', ' ') USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE api.records
     SET status = v_target,
         metadata_version = metadata_version + 1,
         updated_at = now(), updated_by_user_id = v_user
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  INSERT INTO api.request_details (record_id, workspace_id, decided_by, decided_at, decision_note)
  VALUES (v_record.id, v_workspace_id, v_user, now(), nullif(btrim(p_note), ''))
  ON CONFLICT (record_id) DO UPDATE
     SET decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
         decision_note = EXCLUDED.decision_note;
  v_requester := v_record.created_by_user_id;
  PERFORM internal.notify_request(v_record, v_requester,
    'Request ' || v_record.identifier || ' ' || p_decision,
    coalesce(api.workspace_member_label(v_user), 'A colleague') || ' ' || p_decision || ' your request: ' || v_record.title);
  RETURN v_record;
END $function$;
--> statement-breakpoint
-- A report's status mirrors its record's, so it can be any status of the lab's workflow. The built-in words are still enforced by update_report_definition when the lab has no workflow of its own.
ALTER TABLE api.report_definitions DROP CONSTRAINT report_definitions_status_check;
--> statement-breakpoint
ALTER TABLE api.report_definitions ADD CONSTRAINT report_definitions_status_check CHECK (btrim(status) <> '');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.update_report_definition(p_workspace_id uuid, p_report_id uuid, p_title text DEFAULT NULL::text, p_subtitle text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_template_record_id uuid DEFAULT NULL::uuid, p_review_submission_id uuid DEFAULT NULL::uuid)
 RETURNS api.report_definitions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result api.report_definitions; report_record api.records; next_title text; next_status text; v_workflow jsonb;
BEGIN IF api.has_capability(api.current_workspace_id(), 'work.reports') IS NOT TRUE THEN RAISE EXCEPTION 'not permitted: needs work.reports' USING ERRCODE = '42501'; END IF; -- capability-guard
 IF p_report_id IS NOT NULL THEN PERFORM internal.assert_object_access('report',p_report_id,'edit'); END IF;
 IF p_template_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_template_record_id,'view'); END IF;
  SELECT d.* INTO result FROM api.report_definitions d WHERE d.id=p_report_id AND d.workspace_id=p_workspace_id FOR UPDATE;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033'; END IF;
  IF result.id IS NULL OR NOT api.is_workspace_writer(p_workspace_id) THEN RAISE EXCEPTION 'Report not found in target workspace' USING ERRCODE='42501'; END IF;
  SELECT * INTO report_record FROM api.records WHERE id=result.record_id FOR UPDATE;
  IF report_record.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Report is locked' USING ERRCODE='SB011'; END IF;
  next_title:=coalesce(nullif(btrim(p_title),''),report_record.title); next_status:=coalesce(p_status,report_record.status);
  v_workflow := internal.resolve_record_workflow(report_record.workspace_id, 'report');
  IF v_workflow ->> 'source' <> 'built_in' THEN
    -- The lab's own workflow: a changed status takes the same rules as any move.
    IF next_status IS DISTINCT FROM report_record.status THEN
      report_record := internal.apply_workflow_move(report_record, v_workflow, next_status, NULL);
    END IF;
    next_status := report_record.status;
  ELSIF next_status NOT IN ('draft','in_review','approved','published','archived') THEN RAISE EXCEPTION 'invalid Report status' USING ERRCODE='SB045'; END IF;
  UPDATE api.records SET title=next_title,status=next_status,metadata_version=metadata_version+1,updated_at=now(),updated_by_user_id=api.current_user_id()
    WHERE id=report_record.id RETURNING * INTO report_record;
  UPDATE api.report_definitions SET title=report_record.title,status=report_record.status,project_id=report_record.project_id,
    subtitle=coalesce(p_subtitle,subtitle),template_record_id=coalesce(p_template_record_id,template_record_id),review_submission_id=coalesce(p_review_submission_id,review_submission_id),
    version=CASE WHEN report_record.status IS DISTINCT FROM result.status THEN version+1 ELSE version END,last_saved_at=now(),updated_at=now(),updated_by_user_id=api.current_user_id()
    WHERE id=p_report_id RETURNING * INTO result;
  RETURN result;
END $function$;
--> statement-breakpoint
-- A request the people who handle it have decided shows in its author's work, in whatever words the lab's workflow gives the decision.
CREATE OR REPLACE VIEW internal.my_work_items_pre_shipments AS
SELECT my_work_items_pre_requests.kind,
    my_work_items_pre_requests.record_id,
    my_work_items_pre_requests.identifier,
    my_work_items_pre_requests.title,
    my_work_items_pre_requests.project_id,
    my_work_items_pre_requests.reason,
    my_work_items_pre_requests.due_at,
    my_work_items_pre_requests.state,
    my_work_items_pre_requests.created_at,
    my_work_items_pre_requests.source_type,
    my_work_items_pre_requests.source_id,
    my_work_items_pre_requests.parser_version_id,
    my_work_items_pre_requests.connector_id,
    my_work_items_pre_requests.revision_id,
    my_work_items_pre_requests.dataset_id,
    my_work_items_pre_requests.row_id,
    my_work_items_pre_requests.field_id
   FROM internal.my_work_items_pre_requests
UNION ALL
 SELECT 'request_submitted'::text AS kind,
    r.id AS record_id,
    r.identifier,
    r.title,
    r.project_id,
    concat_ws(' · '::text, m.name, ('Asked by '::text || COALESCE(api.workspace_member_label(r.created_by_user_id), 'a colleague'::text))) AS reason,
    NULL::timestamp with time zone AS due_at,
    'needs_action'::text AS state,
    r.created_at,
    'request'::text AS source_type,
    r.id AS source_id,
    NULL::uuid AS parser_version_id,
    NULL::uuid AS connector_id,
    NULL::uuid AS revision_id,
    NULL::uuid AS dataset_id,
    NULL::uuid AS row_id,
    NULL::uuid AS field_id
   FROM (api.records r
     JOIN api.record_models m ON (((m.workspace_id = r.workspace_id) AND (m.key = r.kind))))
  WHERE ((r.workspace_id = api.current_workspace_id()) AND (r.status = 'requested'::text) AND (r.deleted_at IS NULL) AND (EXISTS ( SELECT 1
           FROM api.request_forms f
          WHERE ((f.workspace_id = r.workspace_id) AND (f.model_key = r.kind)))) AND internal.is_request_handler(r.workspace_id, r.kind, api.current_user_id()))
UNION ALL
 SELECT 'request_update'::text AS kind,
    r.id AS record_id,
    r.identifier,
    r.title,
    r.project_id,
    concat_ws(' · '::text, ((initcap(r.status) || ' by '::text) || COALESCE(api.workspace_member_label(d.decided_by), 'a colleague'::text)), d.decision_note) AS reason,
    NULL::timestamp with time zone AS due_at,
        CASE
            WHEN internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active', 'in_review'], ARRAY['accepted']) THEN 'following'::text
            ELSE 'needs_action'::text
        END AS state,
    COALESCE(d.decided_at, r.updated_at) AS created_at,
    'request'::text AS source_type,
    r.id AS source_id,
    NULL::uuid AS parser_version_id,
    NULL::uuid AS connector_id,
    NULL::uuid AS revision_id,
    NULL::uuid AS dataset_id,
    NULL::uuid AS row_id,
    NULL::uuid AS field_id
   FROM (api.records r
     LEFT JOIN api.request_details d ON ((d.record_id = r.id)))
  WHERE ((r.workspace_id = api.current_workspace_id()) AND internal.status_is(r.workspace_id, r.kind, r.status, ARRAY['active', 'in_review', 'done', 'cancelled'], ARRAY['accepted', 'declined', 'completed']) AND (r.deleted_at IS NULL) AND (r.created_by_user_id = api.current_user_id()) AND (COALESCE(d.decided_at, r.updated_at) > (now() - '30 days'::interval)) AND (EXISTS ( SELECT 1
           FROM api.request_forms f
          WHERE ((f.workspace_id = r.workspace_id) AND (f.model_key = r.kind)))));
--> statement-breakpoint
