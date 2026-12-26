-- A report section keeps everything it shows.
--
-- Binding a section to a sheet stored only the sheet's id, so the table was
-- missing from the report page and from every download. The section now also
-- keeps the submitted sheet's columns and rows, and the numbers recorded for
-- an analysis. A locked report is left as it was signed: readers look its
-- tables up from the submitted version instead.

CREATE FUNCTION internal.report_block_evidence(p_revision_id uuid, p_block_id text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'sheet', (
      SELECT jsonb_build_object(
        'blockId', e.block_id, 'instanceId', e.instance_id,
        'instanceRevision', e.instance_revision,
        'sourceDefinitionVersionId', e.source_definition_version_id,
        'instanceState', e.instance_state, 'datasetBindings', e.dataset_versions,
        'composedGrid', e.composed_grid)
        FROM api.revision_sheet_evidence e
       WHERE e.revision_id = p_revision_id AND e.block_id::text = p_block_id),
    'analysisResult', (
      SELECT jsonb_build_object(
        'blockId', a.block_id, 'status', a.status, 'result', a.result,
        'limits', a.limits, 'engineVersion', a.engine_version, 'error', a.error,
        'addedAfterSubmission', a.added_after_submission, 'recordedAt', a.created_at)
        FROM api.revision_analysis_results a
       WHERE a.revision_id = p_revision_id AND a.block_id::text = p_block_id)
  ))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.report_block_evidence(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.report_block_evidence(uuid, text) FROM PUBLIC;
--> statement-breakpoint
-- The blocks of a submitted version, in the order they were written.
CREATE FUNCTION internal.revision_blocks(p_revision api.revisions) RETURNS TABLE(value jsonb, ordinality bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT b.value, row_number() OVER (ORDER BY coalesce((b.value->>'order')::numeric, b.n), b.n)
    FROM jsonb_array_elements(coalesce(p_revision.canonical_snapshot->'blocks', p_revision.block_snapshot, '[]'::jsonb)) WITH ORDINALITY b(value, n)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.revision_blocks(api.revisions) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.revision_blocks(api.revisions) FROM PUBLIC;
--> statement-breakpoint
-- The plain HTML kept with each generation: tables, values and text.
CREATE FUNCTION internal.report_payload_html(p_payload jsonb) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_type text := p_payload #>> '{block,type}';
  v_block jsonb := p_payload #> '{block,payload}';
  v_columns jsonb;
  v_rows jsonb;
  v_out text;
BEGIN
  IF v_type = 'metric' THEN
    RETURN '<p class="body">'||internal.html_escape(concat_ws(' ', nullif(v_block->>'label','')||':', v_block->>'value', v_block->>'unit'))||'</p>'||chr(10)||
      CASE WHEN coalesce(v_block->>'provenance','') <> '' THEN '<p class="meta">'||internal.html_escape(v_block->>'provenance')||'</p>'||chr(10) ELSE '' END;
  END IF;
  IF jsonb_typeof(p_payload #> '{comparison,rows}') = 'array' THEN
    RETURN '<table><thead><tr><th>Experiment</th><th>Title</th><th>Measured</th><th>Value</th><th>Outcome</th><th>Conclusion</th></tr></thead><tbody>'||(
      SELECT coalesce(string_agg('<tr><td>'||concat_ws('</td><td>',
               internal.html_escape(coalesce(r.value->>'identifier','')), internal.html_escape(coalesce(r.value->>'title','')),
               internal.html_escape(coalesce(r.value->>'measured','')), internal.html_escape(btrim(concat_ws(' ', r.value->>'value', r.value->>'unit'))),
               internal.html_escape(replace(coalesce(r.value->>'verdict',''),'_',' ')), internal.html_escape(coalesce(r.value->>'conclusion','')))||'</td></tr>', '' ORDER BY r.ordinality), '')
        FROM jsonb_array_elements(p_payload #> '{comparison,rows}') WITH ORDINALITY r)||'</tbody></table>'||chr(10);
  END IF;
  v_columns := coalesce(p_payload #> '{sheet,composedGrid,columns}', p_payload #> '{sheet,composedGrid,fields}', CASE WHEN v_type = 'table' THEN v_block->'columns' END);
  v_rows := coalesce(p_payload #> '{sheet,composedGrid,rows}', CASE WHEN v_type = 'table' THEN v_block->'rows' END);
  IF jsonb_typeof(v_columns) = 'array' AND jsonb_typeof(v_rows) = 'array' THEN
    SELECT '<table><thead><tr>'||coalesce(string_agg('<th>'||internal.html_escape(CASE WHEN jsonb_typeof(c.value) = 'object' THEN c.value->>'label' ELSE c.value #>> '{}' END)||'</th>', '' ORDER BY c.ordinality), '')||'</tr></thead><tbody>'
      INTO v_out FROM jsonb_array_elements(v_columns) WITH ORDINALITY c;
    SELECT v_out||coalesce(string_agg('<tr>'||(
             SELECT coalesce(string_agg('<td>'||internal.html_escape(cell.value #>> '{}')||'</td>', '' ORDER BY cell.ordinality), '')
               FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.value) = 'array' THEN r.value ELSE '[]'::jsonb END) WITH ORDINALITY cell
           )||'</tr>', '' ORDER BY r.ordinality), '')||'</tbody></table>'||chr(10)
      INTO v_out FROM jsonb_array_elements(v_rows) WITH ORDINALITY r;
    RETURN v_out;
  END IF;
  v_out := internal.report_payload_text(p_payload);
  RETURN CASE WHEN v_out IS NULL THEN '' ELSE '<p class="body">'||internal.html_escape(v_out)||'</p>'||chr(10) END;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.report_payload_html(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.report_payload_html(jsonb) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.bind_report_section_source(p_workspace_id uuid, p_section_id uuid, p_source_revision_id uuid, p_source_ref jsonb DEFAULT '{}'::jsonb)
 RETURNS api.report_sections
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v api.report_sections;
  v_rev api.revisions;
  v_snapshot jsonb;
  v_block_id text;
  v_blocks jsonb;
  v_block jsonb;
  v_frozen jsonb;
  v_status text := 'valid';
  v_detail jsonb := '{}'::jsonb;
BEGIN
 IF p_section_id IS NOT NULL THEN PERFORM internal.assert_object_access('section',p_section_id,'edit'); END IF;
 IF p_source_revision_id IS NOT NULL THEN PERFORM internal.assert_object_access('revision',p_source_revision_id,'view'); END IF;
 IF NOT internal.sources_readable(p_source_ref) THEN RAISE EXCEPTION 'Source access denied' USING ERRCODE='42501'; END IF;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  SELECT * INTO v FROM api.report_sections WHERE id=p_section_id AND workspace_id=p_workspace_id;
  IF v IS NULL THEN RAISE EXCEPTION 'section not found' USING ERRCODE='SB048'; END IF;
  SELECT * INTO v_rev FROM api.revisions WHERE id=p_source_revision_id AND workspace_id=p_workspace_id;
  IF v_rev IS NULL THEN RAISE EXCEPTION 'revision not found' USING ERRCODE='SB049'; END IF;
  v_snapshot := COALESCE(v_rev.canonical_snapshot, v_rev.block_snapshot);
  -- Freeze the referenced block, or the whole snapshot for record_metadata.
  v_block_id := p_source_ref->>'blockId';
  IF v_block_id IS NOT NULL THEN
    v_blocks := COALESCE(v_snapshot->'blocks', v_snapshot);
    IF jsonb_typeof(v_blocks)='array' THEN
      SELECT elem INTO v_block FROM jsonb_array_elements(v_blocks) elem WHERE elem->>'id'=v_block_id LIMIT 1;
    ELSIF jsonb_typeof(v_blocks)='object' THEN
      v_block := v_blocks->v_block_id;
    END IF;
    IF v_block IS NULL THEN
      v_status := 'missing_source';
      v_detail := jsonb_build_object('blockId',v_block_id,'reason','block not found in frozen snapshot');
      v_frozen := '{}'::jsonb;
    ELSE
      v_frozen := jsonb_build_object('block',v_block,'revisionDigest',v_rev.integrity_digest)
        || internal.report_block_evidence(v_rev.id, v_block_id);
    END IF;
  ELSE
    v_frozen := jsonb_build_object('snapshot',v_snapshot,'revisionDigest',v_rev.integrity_digest);
  END IF;
  -- Flag locked source records: still valid frozen evidence, but surfaced.
  IF EXISTS(SELECT 1 FROM api.records WHERE id=v_rev.record_id AND locked_at IS NOT NULL) THEN
    v_status := 'locked';
    v_detail := v_detail || jsonb_build_object('lockedAt', (SELECT locked_at FROM api.records WHERE id=v_rev.record_id));
  END IF;
  UPDATE api.report_sections SET
    source_revision_id=p_source_revision_id,
    source_ref=COALESCE(p_source_ref,'{}'::jsonb),
    frozen_payload=v_frozen,
    validation_status=v_status,
    validation_detail=v_detail,
    updated_at=now(),
    updated_by_user_id=api.current_user_id()
  WHERE id=p_section_id RETURNING * INTO v;
  RETURN v;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.generate_report(p_workspace_id uuid, p_report_id uuid, p_output_format text DEFAULT 'html'::text)
 RETURNS api.report_generations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_report api.report_definitions;
  v_sec api.report_sections;
  v_inputs jsonb;
  v_section_inputs jsonb := '[]'::jsonb;
  v_html text;
  v_section_html text;
  v_pos int := 0;
  v_gen api.report_generations;
BEGIN
  IF p_report_id IS NOT NULL AND NOT (internal.can_access_object('report',p_report_id,'edit') OR internal.can_access_object('report',p_report_id,'review')) THEN
    RAISE EXCEPTION 'Object access denied' USING ERRCODE='42501';
  END IF;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  IF p_output_format NOT IN ('html','pdf') THEN
    RAISE EXCEPTION 'invalid output format' USING ERRCODE='SB047';
  END IF;
  SELECT * INTO v_report FROM api.report_definitions WHERE id=p_report_id AND workspace_id=p_workspace_id;
  IF v_report IS NULL THEN RAISE EXCEPTION 'report not found' USING ERRCODE='SB046'; END IF;
  -- Deterministic inputs: ordered section identity + frozen payload digest.
  FOR v_sec IN SELECT * FROM api.report_sections WHERE report_id=p_report_id ORDER BY position LOOP
    v_section_inputs := v_section_inputs || jsonb_build_array(jsonb_build_object(
      'position',v_pos,
      'sectionId',v_sec.id,
      'title',v_sec.title,
      'description',v_sec.description,
      'sectionType',v_sec.section_type,
      'sourceType',v_sec.source_type,
      'sourceRevisionId',v_sec.source_revision_id,
      'sourceRef',v_sec.source_ref,
      'frozenPayload',v_sec.frozen_payload
    ));
    v_pos := v_pos + 1;
  END LOOP;
  v_inputs := jsonb_build_object(
    'reportId',v_report.id,
    'reportVersion',v_report.version,
    'documentIdentifier',v_report.document_identifier,
    'title',v_report.title,
    'subtitle',v_report.subtitle,
    'outputFormat',p_output_format,
    'sections',v_section_inputs
  );
  -- Build deterministic HTML. Everything a person typed is escaped.
  v_html := '<!DOCTYPE html>'||chr(10)||'<html lang="en">'||chr(10)||
    '<head>'||chr(10)||'<meta charset="utf-8"/>'||chr(10)||
    '<title>'||internal.html_escape(v_report.title)||'</title>'||chr(10)||
    '<style>body{font-family:system-ui,sans-serif;max-width:820px;margin:2rem auto;padding:0 1rem;color:#111}h1{font-size:1.6rem}.subtitle{color:#555;font-style:italic}section{margin:1.5rem 0;padding-bottom:1rem;border-bottom:1px solid #eee}section h2{font-size:1.15rem}.meta{font-size:.8rem;color:#666}.body{white-space:pre-wrap}table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{border:1px solid #ddd;padding:.3rem .5rem;text-align:left}th{background:#f5f5f5}</style>'||chr(10)||
    '</head>'||chr(10)||'<body>'||chr(10)||
    '<h1>'||internal.html_escape(v_report.title)||'</h1>'||chr(10)||
    CASE WHEN v_report.subtitle IS NOT NULL THEN '<p class="subtitle">'||internal.html_escape(v_report.subtitle)||'</p>'||chr(10) ELSE '' END||
    '<p class="meta">'||internal.html_escape(v_report.document_identifier)||' · v'||v_report.version||'</p>'||chr(10);
  FOR v_sec IN SELECT * FROM api.report_sections WHERE report_id=p_report_id ORDER BY position LOOP
    v_section_html := '<section>'||chr(10)||
      '<h2>'||COALESCE(v_sec.position+1,0)::text||'. '||internal.html_escape(v_sec.title)||'</h2>'||chr(10);
    IF v_sec.description IS NOT NULL THEN
      v_section_html := v_section_html||'<p class="body">'||internal.html_escape(v_sec.description)||'</p>'||chr(10);
    END IF;
    IF v_sec.source_revision_id IS NOT NULL THEN
      v_section_html := v_section_html||internal.report_payload_html(v_sec.frozen_payload);
      v_section_html := v_section_html||
        '<p class="meta">From '||COALESCE(internal.html_escape(v_sec.source_ref->>'recordIdentifier'),'a record')||
        ' · revision '||substring(v_sec.source_revision_id::text,1,8)||'</p>'||chr(10);
    ELSIF v_sec.source_type = 'comparison' THEN
      v_section_html := v_section_html||internal.report_payload_html(v_sec.frozen_payload);
    END IF;
    v_section_html := v_section_html||'</section>'||chr(10);
    v_html := v_html||v_section_html;
  END LOOP;
  v_html := v_html||'</body>'||chr(10)||'</html>'||chr(10);
  INSERT INTO api.report_generations(
    workspace_id, report_id, report_version, generation_inputs, output_format,
    output_checksum, output_size_bytes, output_html, actor_user_id
  ) VALUES(
    p_workspace_id, p_report_id, v_report.version, v_inputs, p_output_format,
    encode(sha256(convert_to(v_inputs::text,'UTF8')),'hex'),
    octet_length(v_html), v_html, api.current_user_id()
  ) RETURNING * INTO v_gen;
  RETURN v_gen;
END $function$;
--> statement-breakpoint
-- Sections already bound gain their tables. No one edited them, so nothing is announced.
ALTER TABLE api.report_sections DISABLE TRIGGER USER;
--> statement-breakpoint
UPDATE api.report_sections s
   SET frozen_payload = s.frozen_payload || internal.report_block_evidence(s.source_revision_id, s.source_ref->>'blockId')
  FROM api.report_definitions d
  JOIN api.records r ON r.id = d.record_id
 WHERE d.id = s.report_id
   AND r.locked_at IS NULL
   AND s.source_revision_id IS NOT NULL
   AND s.frozen_payload ? 'block';
--> statement-breakpoint
ALTER TABLE api.report_sections ENABLE TRIGGER USER;
--> statement-breakpoint
-- A section can compare several experiments: one row each, with the value they
-- measured, their outcome and conclusion.
ALTER TABLE api.report_sections DROP CONSTRAINT report_sections_source_type_check;
--> statement-breakpoint
ALTER TABLE api.report_sections ADD CONSTRAINT report_sections_source_type_check CHECK (source_type IN ('free_text','revision_block','chart_block','table_block','file_object','record_metadata','comparison'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.add_report_section(p_workspace_id uuid, p_report_id uuid, p_title text, p_description text DEFAULT NULL::text, p_section_type text DEFAULT 'text'::text, p_source_type text DEFAULT 'free_text'::text)
 RETURNS api.report_sections
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v api.report_sections;
  v_pos int;
BEGIN
 IF p_report_id IS NOT NULL THEN PERFORM internal.assert_object_access('report',p_report_id,'edit'); END IF;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM api.report_definitions WHERE id=p_report_id AND workspace_id=p_workspace_id) THEN
    RAISE EXCEPTION 'report not found' USING ERRCODE='SB046';
  END IF;
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'invalid section title' USING ERRCODE='SB044';
  END IF;
  IF p_section_type NOT IN ('text','table','chart','file','record_metadata','composite') THEN
    RAISE EXCEPTION 'invalid section type' USING ERRCODE='SB047';
  END IF;
  IF p_source_type NOT IN ('free_text','revision_block','chart_block','table_block','file_object','record_metadata','comparison') THEN
    RAISE EXCEPTION 'invalid source type' USING ERRCODE='SB047';
  END IF;
  SELECT COALESCE(max(position)+1,0) INTO v_pos FROM api.report_sections WHERE report_id=p_report_id;
  INSERT INTO api.report_sections(
    workspace_id, report_id, position, title, description, section_type, source_type,
    created_by_user_id, updated_by_user_id
  ) VALUES(
    p_workspace_id, p_report_id, v_pos, btrim(p_title), p_description, p_section_type, p_source_type,
    api.current_user_id(), api.current_user_id()
  ) RETURNING * INTO v;
  RETURN v;
END $function$;
--> statement-breakpoint
-- A comparison is only as readable as the versions it quotes.
CREATE OR REPLACE FUNCTION internal.can_access_object(p_kind text, p_id uuid, p_permission text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE project uuid; workspace uuid; parent uuid; payload jsonb; item record;
BEGIN
  IF p_id IS NULL OR p_permission NOT IN ('view','edit','review','manage') THEN RETURN false; END IF;
  CASE p_kind
    WHEN 'analysis_view' THEN SELECT workspace_id INTO workspace FROM api.analysis_views WHERE id=p_id; WHEN 'project' THEN SELECT workspace_id,id INTO workspace,project FROM api.projects WHERE id=p_id;
    WHEN 'record' THEN SELECT workspace_id,project_id INTO workspace,project FROM api.records WHERE id=p_id;
    WHEN 'dataset' THEN SELECT workspace_id,primary_project_id INTO workspace,project FROM api.datasets WHERE id=p_id;
    WHEN 'instance' THEN
      SELECT workspace_id,project_id,notebook_record_id,state INTO workspace,project,parent,payload FROM api.sheet_instances WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
      IF NOT internal.sources_readable(payload) THEN RETURN false; END IF;
    WHEN 'revision' THEN
      SELECT record_id,canonical_snapshot INTO parent,payload FROM api.revisions WHERE id=p_id;
      IF NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
      IF NOT internal.sources_readable(payload) THEN RETURN false; END IF;
      FOR item IN SELECT instance_state,dataset_versions FROM api.revision_sheet_evidence WHERE revision_id=p_id LOOP
        IF NOT internal.sources_readable(item.instance_state) OR NOT internal.sources_readable(item.dataset_versions) THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    WHEN 'submission' THEN SELECT record_id INTO parent FROM api.review_submissions WHERE id=p_id; RETURN internal.can_access_object('record',parent,p_permission);
    WHEN 'block' THEN SELECT record_id INTO parent FROM api.blocks WHERE id=p_id; RETURN internal.can_access_object('record',parent,p_permission);
    WHEN 'table' THEN SELECT record_id INTO parent FROM api.scientific_tables WHERE id=p_id; RETURN internal.can_access_object('record',parent,p_permission);
    WHEN 'dataset_row' THEN SELECT dataset_id INTO parent FROM api.dataset_rows WHERE id=p_id; RETURN internal.can_access_object('dataset',parent,p_permission);
    WHEN 'dataset_flag' THEN SELECT dataset_id INTO parent FROM api.dataset_value_flags WHERE id=p_id; RETURN internal.can_access_object('dataset',parent,p_permission);
    WHEN 'dataset_version' THEN SELECT dataset_id INTO parent FROM api.dataset_versions WHERE id=p_id; RETURN internal.can_access_object('dataset',parent,p_permission);
    WHEN 'comment' THEN
      SELECT workspace_id,record_id,sheet_instance_id INTO workspace,parent,project FROM api.comments WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
      IF project IS NOT NULL AND NOT internal.can_access_object('instance',project,p_permission) THEN RETURN false; END IF;
      RETURN workspace=api.current_workspace_id() AND api.is_workspace_member(workspace) AND (parent IS NOT NULL OR project IS NOT NULL);
    WHEN 'file' THEN SELECT workspace_id,record_id INTO workspace,parent FROM api.file_objects WHERE id=p_id; IF parent IS NOT NULL THEN RETURN internal.can_access_object('record',parent,p_permission); END IF;
    WHEN 'import_file' THEN SELECT workspace_id,dataset_id INTO workspace,parent FROM api.dataset_import_files WHERE id=p_id; IF parent IS NOT NULL THEN RETURN internal.can_access_object('dataset',parent,p_permission); END IF;
    WHEN 'folder' THEN SELECT workspace_id,project_id INTO workspace,project FROM api.folders WHERE id=p_id;
    WHEN 'run' THEN
      SELECT workspace_id,project_id INTO workspace,project FROM api.instrument_runs WHERE id=p_id;
      IF EXISTS(SELECT 1 FROM api.instrument_run_links l WHERE l.run_id=p_id AND NOT internal.can_access_object('record',l.linked_record_id,'view')) THEN RETURN false; END IF;
    WHEN 'report' THEN
      SELECT workspace_id,project_id,record_id INTO workspace,project,parent FROM api.report_definitions WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
      IF EXISTS(SELECT 1 FROM api.report_sections s WHERE s.report_id=p_id AND
        ((s.source_revision_id IS NOT NULL AND NOT internal.can_access_object('revision',s.source_revision_id,'view')) OR NOT internal.sources_readable(s.source_ref) OR EXISTS(
          SELECT 1 FROM jsonb_array_elements(CASE WHEN s.source_type='comparison' AND jsonb_typeof(s.source_ref->'comparison')='array' THEN s.source_ref->'comparison' ELSE '[]'::jsonb END) c
           WHERE NOT internal.can_access_object('revision',(c.value->>'revisionId')::uuid,'view')))) THEN RETURN false; END IF;
    WHEN 'section' THEN SELECT report_id INTO parent FROM api.report_sections WHERE id=p_id; RETURN internal.can_access_object('report',parent,p_permission);
    WHEN 'booking' THEN
      SELECT workspace_id,project_id,linked_experiment_record_id INTO workspace,project,parent FROM api.calendar_bookings WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,'view') THEN RETURN false; END IF;
    WHEN 'task' THEN
      SELECT workspace_id,project_id,study_record_id INTO workspace,project,parent FROM api.study_tasks WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
    WHEN 'workstream' THEN
      SELECT workspace_id,project_id,study_record_id INTO workspace,project,parent FROM api.study_workstreams WHERE id=p_id;
      IF parent IS NOT NULL AND NOT internal.can_access_object('record',parent,p_permission) THEN RETURN false; END IF;
    WHEN 'resource' THEN SELECT workspace_id,project_id INTO workspace,project FROM api.calendar_resources WHERE id=p_id;
    WHEN 'dependency' THEN
      SELECT predecessor_id,successor_id INTO parent,project FROM api.study_task_dependencies WHERE id=p_id;
      RETURN internal.can_access_object('task',parent,p_permission) AND internal.can_access_object('task',project,p_permission);
    WHEN 'design' THEN SELECT workspace_id,project_id INTO workspace,project FROM api.plate_designs WHERE id=p_id;
    ELSE RETURN false;
  END CASE;
  IF workspace IS NULL OR workspace IS DISTINCT FROM api.current_workspace_id() THEN RETURN false; END IF;
  IF coalesce(api.claim_probe()->>'role','') = 'api_client' THEN
    RETURN CASE WHEN p_permission='view' THEN api.is_workspace_member(workspace) ELSE api.is_workspace_writer(workspace) END;
  END IF;
  IF project IS NULL THEN
    RETURN coalesce(api.claim_probe()->>'role','') IN ('authenticated','api_client') AND
      CASE WHEN p_permission='view' THEN api.is_workspace_member(workspace) ELSE api.is_workspace_writer(workspace) END;
  END IF;
  RETURN CASE p_permission WHEN 'view' THEN internal.can_view_project(project)
    WHEN 'edit' THEN internal.can_edit_project(project) WHEN 'review' THEN internal.can_review_project(project)
    WHEN 'manage' THEN internal.can_manage_project(project) END;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.validate_report(p_workspace_id uuid, p_report_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_summary jsonb;
  v_sec api.report_sections;
  v_rev api.revisions;
  v_status text;
  v_detail jsonb;
  v_valid int := 0;
  v_missing int := 0;
  v_stale int := 0;
  v_locked int := 0;
BEGIN
 IF p_report_id IS NOT NULL THEN PERFORM internal.assert_object_access('report',p_report_id,'view'); END IF;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM api.report_definitions WHERE id=p_report_id AND workspace_id=p_workspace_id) THEN
    RAISE EXCEPTION 'report not found' USING ERRCODE='SB046';
  END IF;
  FOR v_sec IN SELECT * FROM api.report_sections WHERE report_id=p_report_id ORDER BY position LOOP
    v_status := 'valid';
    v_detail := '{}'::jsonb;
    IF v_sec.source_type = 'comparison' THEN
      IF jsonb_array_length(coalesce(v_sec.source_ref->'comparison','[]'::jsonb)) = 0 THEN
        v_status := 'missing_source';
        v_detail := jsonb_build_object('reason','no experiments chosen');
      ELSIF EXISTS(SELECT 1 FROM jsonb_array_elements(v_sec.source_ref->'comparison') c
                    WHERE NOT EXISTS(SELECT 1 FROM api.revisions r WHERE r.id=(c.value->>'revisionId')::uuid AND r.workspace_id=p_workspace_id)) THEN
        v_status := 'missing_source';
        v_detail := jsonb_build_object('reason','source revision no longer exists');
      END IF;
    ELSIF v_sec.source_revision_id IS NULL AND v_sec.source_type <> 'free_text' THEN
      v_status := 'stale';
      v_detail := jsonb_build_object('reason','section references live data instead of a frozen revision');
    ELSIF v_sec.source_revision_id IS NOT NULL THEN
      SELECT * INTO v_rev FROM api.revisions WHERE id=v_sec.source_revision_id AND workspace_id=p_workspace_id;
      IF v_rev IS NULL THEN
        v_status := 'missing_source';
        v_detail := jsonb_build_object('reason','source revision no longer exists');
      ELSIF (v_sec.source_ref->>'blockId') IS NOT NULL
            AND (v_sec.frozen_payload = '{}'::jsonb) THEN
        v_status := 'missing_source';
        v_detail := jsonb_build_object('blockId',v_sec.source_ref->>'blockId','reason','frozen payload empty');
      END IF;
      IF v_status='valid' AND EXISTS(SELECT 1 FROM api.records WHERE id=v_rev.record_id AND locked_at IS NOT NULL) THEN
        v_status := 'locked';
        v_detail := jsonb_build_object('lockedAt',(SELECT locked_at FROM api.records WHERE id=v_rev.record_id));
      END IF;
    END IF;
    UPDATE api.report_sections SET validation_status=v_status, validation_detail=v_detail, updated_at=now()
      WHERE id=v_sec.id;
    v_valid := v_valid + (v_status='valid')::int;
    v_missing := v_missing + (v_status='missing_source')::int;
    v_stale := v_stale + (v_status='stale')::int;
    v_locked := v_locked + (v_status='locked')::int;
  END LOOP;
  v_summary := jsonb_build_object(
    'reportId',p_report_id,
    'sections',(SELECT count(*) FROM api.report_sections WHERE report_id=p_report_id),
    'valid',v_valid,
    'missingSource',v_missing,
    'stale',v_stale,
    'locked',v_locked,
    'ready',(v_missing=0 AND v_stale=0)
  );
  RETURN v_summary;
END $function$;
--> statement-breakpoint
CREATE FUNCTION api.compare_report_records(p_workspace_id uuid, p_section_id uuid, p_record_ids uuid[], p_revision_ids uuid[] DEFAULT NULL) RETURNS api.report_sections
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.report_sections;
  v_record api.records;
  v_rev api.revisions;
  v_id uuid;
  v_metric jsonb;
  v_conclusion jsonb;
  v_refs jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  PERFORM internal.assert_object_access('section',p_section_id,'edit');
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  IF coalesce(cardinality(p_record_ids),0) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'choose between 1 and 100 experiments' USING ERRCODE='SB047';
  END IF;
  IF p_revision_ids IS NOT NULL AND cardinality(p_revision_ids) <> cardinality(p_record_ids) THEN
    RAISE EXCEPTION 'give one version for each experiment' USING ERRCODE='SB047';
  END IF;
  FOR i IN 1..cardinality(p_record_ids) LOOP
    v_id := p_record_ids[i];
    PERFORM internal.assert_object_access('record',v_id,'view');
    SELECT * INTO v_record FROM api.records WHERE id=v_id AND workspace_id=p_workspace_id;
    SELECT * INTO v_rev FROM api.revisions
     WHERE record_id=v_id AND (p_revision_ids IS NULL OR id=p_revision_ids[i])
     ORDER BY created_at DESC, id DESC LIMIT 1;
    IF v_rev.id IS NULL THEN
      RAISE EXCEPTION '% has not been submitted yet', v_record.identifier USING ERRCODE='SB049';
    END IF;
    PERFORM internal.assert_object_access('revision',v_rev.id,'view');
    SELECT b.value->'payload' INTO v_metric FROM internal.revision_blocks(v_rev) b
     WHERE b.value->>'type'='metric' AND coalesce(b.value #>> '{payload,value}','')<>'' ORDER BY b.ordinality LIMIT 1;
    SELECT b.value->'payload' INTO v_conclusion FROM internal.revision_blocks(v_rev) b
     WHERE b.value->>'type'='conclusion' ORDER BY b.ordinality DESC LIMIT 1;
    v_refs := v_refs || jsonb_build_object('recordId',v_id,'revisionId',v_rev.id,'recordIdentifier',v_record.identifier,'revisionVersion',v_rev.structure_version);
    v_rows := v_rows || jsonb_build_object(
      'recordId',v_id,'identifier',v_record.identifier,'title',v_record.title,'revisionVersion',v_rev.structure_version,
      'measured',v_metric->'label','value',v_metric->'value','unit',v_metric->'unit',
      'verdict',v_conclusion->'verdict','conclusion',v_conclusion->'text');
  END LOOP;
  UPDATE api.report_sections SET
    section_type='table', source_type='comparison', source_revision_id=NULL,
    source_ref=jsonb_build_object('comparison',v_refs),
    frozen_payload=jsonb_build_object('comparison',jsonb_build_object('rows',v_rows)),
    validation_status='valid', validation_detail='{}'::jsonb,
    updated_at=now(), updated_by_user_id=api.current_user_id()
  WHERE id=p_section_id AND workspace_id=p_workspace_id RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
CREATE FUNCTION api.draft_report(p_workspace_id uuid, p_title text, p_record_ids uuid[], p_project_id uuid DEFAULT NULL, p_subtitle text DEFAULT NULL) RETURNS api.report_definitions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_report api.report_definitions;
  v_section api.report_sections;
  v_record api.records;
  v_rev api.revisions;
  v_id uuid;
  v_block record;
  v_named boolean;
  v_title text;
  v_type text;
  v_several boolean := coalesce(cardinality(p_record_ids),0) > 1;
BEGIN
  IF coalesce(cardinality(p_record_ids),0) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'choose between 1 and 50 experiments' USING ERRCODE='SB047';
  END IF;
  v_report := api.create_report_definition(p_workspace_id, p_title, p_subtitle, p_project_id);
  PERFORM api.add_report_section(p_workspace_id, v_report.id, 'Summary');
  IF v_several THEN
    v_section := api.add_report_section(p_workspace_id, v_report.id, 'Results compared', NULL, 'table', 'comparison');
    PERFORM api.compare_report_records(p_workspace_id, v_section.id, p_record_ids);
  END IF;
  FOREACH v_id IN ARRAY p_record_ids LOOP
    PERFORM internal.assert_object_access('record',v_id,'view');
    SELECT * INTO v_record FROM api.records WHERE id=v_id AND workspace_id=p_workspace_id;
    SELECT * INTO v_rev FROM api.revisions WHERE record_id=v_id ORDER BY created_at DESC, id DESC LIMIT 1;
    IF v_rev.id IS NULL THEN
      RAISE EXCEPTION '% has not been submitted yet', v_record.identifier USING ERRCODE='SB049';
    END IF;
    v_named := false;
    FOR v_block IN SELECT b.value, b.value->>'type' AS type FROM internal.revision_blocks(v_rev) b ORDER BY b.ordinality LOOP
      CONTINUE WHEN v_block.type NOT IN ('sheet','table','chart','analysis','metric','conclusion');
      -- The comparison already holds each value and conclusion.
      CONTINUE WHEN v_several AND v_block.type IN ('metric','conclusion');
      v_title := coalesce(
        nullif(btrim(v_block.value #>> '{payload,title}'),''),
        nullif(btrim(v_block.value #>> '{payload,label}'),''),
        CASE WHEN v_block.type='conclusion' THEN 'Conclusion' END,
        -- A sheet has no name of its own, so it goes by what it measured.
        (SELECT nullif(string_agg(c.value->>'label', ', ' ORDER BY c.ordinality), '')
           FROM api.revision_sheet_evidence e, jsonb_array_elements(e.composed_grid->'columns') WITH ORDINALITY c
          WHERE e.revision_id=v_rev.id AND e.block_id::text=v_block.value->>'id' AND c.ordinality BETWEEN 2 AND 4),
        'Results');
      -- With several experiments, each one's first result goes by the experiment.
      IF v_several THEN
        v_title := v_record.title||CASE WHEN v_named THEN ': '||v_title ELSE '' END;
        v_named := true;
      END IF;
      v_type := CASE WHEN v_block.type IN ('sheet','table') THEN 'table' WHEN v_block.type IN ('chart','analysis') THEN 'chart' ELSE 'text' END;
      v_section := api.add_report_section(p_workspace_id, v_report.id, left(v_title,300), NULL, v_type,
        CASE v_type WHEN 'table' THEN 'table_block' WHEN 'chart' THEN 'chart_block' ELSE 'revision_block' END);
      PERFORM api.bind_report_section_source(p_workspace_id, v_section.id, v_rev.id, jsonb_build_object(
        'blockId',v_block.value->>'id','recordId',v_id,'recordIdentifier',v_record.identifier,'revisionVersion',v_rev.structure_version));
    END LOOP;
  END LOOP;
  RETURN v_report;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.compare_report_records(uuid, uuid, uuid[], uuid[]) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION api.draft_report(uuid, text, uuid[], uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.compare_report_records(uuid, uuid, uuid[], uuid[]) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.draft_report(uuid, text, uuid[], uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.compare_report_records(uuid, uuid, uuid[], uuid[]), api.draft_report(uuid, text, uuid[], uuid, text) TO authenticated;
--> statement-breakpoint
-- A change to what a report says is a change to the report, so the list shows
-- when it last changed and a saved copy is reused only while it is still true.
-- Checking a section's source is not a change.
CREATE FUNCTION internal.touch_report_of_section() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.position,NEW.title,NEW.description,NEW.section_type,NEW.source_type,NEW.source_revision_id,NEW.source_ref,NEW.frozen_payload)
     IS NOT DISTINCT FROM (OLD.position,OLD.title,OLD.description,OLD.section_type,OLD.source_type,OLD.source_revision_id,OLD.source_ref,OLD.frozen_payload) THEN
    RETURN NULL;
  END IF;
  UPDATE api.report_definitions SET updated_at=now()
   WHERE id=CASE TG_OP WHEN 'DELETE' THEN OLD.report_id ELSE NEW.report_id END AND updated_at<now();
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER touch_report_of_section AFTER INSERT OR UPDATE OR DELETE ON api.report_sections
  FOR EACH ROW EXECUTE FUNCTION internal.touch_report_of_section();
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('draft_report', '{"operation":"draft_report","rpc":"draft_report","label":"Start a report from experiments","description":"Starts a report that already holds the submitted tables, charts and conclusions of 1 to 50 experiments. More than one also gets a table that compares them. Returns the report. Sends `report.created`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_title","type":"text","required":true,"nullable":false},{"name":"p_record_ids","type":"uuid[]","required":true,"nullable":false},{"name":"p_project_id","type":"uuid","required":false,"nullable":false},{"name":"p_subtitle","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('compare_report_records', '{"operation":"compare_report_records","rpc":"compare_report_records","label":"Compare experiments in a report section","description":"Fills a section with one row for each experiment: what was measured, the result, the outcome and the conclusion, from its latest submitted version. Run it again to bring the table up to date. `p_revision_ids` pins exact versions, in the same order. Returns the section.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_section_id","type":"uuid","required":true,"nullable":false},{"name":"p_record_ids","type":"uuid[]","required":true,"nullable":false},{"name":"p_revision_ids","type":"uuid[]","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('add_report_section', '{"operation":"add_report_section","rpc":"add_report_section","label":"Add a section to a report","description":"Adds a section to the end of a report. `p_section_type` is `text` by default; `p_source_type` says where the content comes from (`free_text` by default, `comparison` for a table filled by `compare_report_records`). Returns the section.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_report_id","type":"uuid","required":true,"nullable":false},{"name":"p_title","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false},{"name":"p_section_type","type":"text","required":false,"nullable":false},{"name":"p_source_type","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
