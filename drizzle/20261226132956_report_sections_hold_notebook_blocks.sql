-- A report section can hold one notebook block, so the report page is written in
-- the notebook's own editor. `content` is that block; a section written through
-- the API or by the assistant leaves it empty and reads from its title and text.
ALTER TABLE api.report_sections ADD COLUMN content jsonb;
--> statement-breakpoint
ALTER TABLE api.report_sections ADD COLUMN version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE api.report_sections DROP CONSTRAINT report_sections_title_check;
--> statement-breakpoint
-- A block needs no heading of its own.
ALTER TABLE api.report_sections ADD CONSTRAINT report_sections_title_check CHECK (
  length(btrim(title)) <= 300 AND (length(btrim(title)) >= 1 OR content IS NOT NULL));
--> statement-breakpoint
ALTER TABLE api.report_sections ADD CONSTRAINT report_sections_content_check CHECK (
  content IS NULL OR (
    source_type = 'free_text'
    AND jsonb_typeof(content) = 'object'
    AND jsonb_typeof(content->'payload') = 'object'
    AND coalesce(content->>'type','') IN ('rich_text','checklist','callout','file','linked_record','metric','conclusion')));
--> statement-breakpoint
-- Goes up with each change to what a section says, so an editor can tell that
-- someone else saved first.
CREATE FUNCTION internal.bump_report_section_version() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
  IF (NEW.title,NEW.description,NEW.content,NEW.source_revision_id,NEW.source_ref,NEW.frozen_payload)
     IS DISTINCT FROM (OLD.title,OLD.description,OLD.content,OLD.source_revision_id,OLD.source_ref,OLD.frozen_payload) THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.bump_report_section_version() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER bump_report_section_version BEFORE UPDATE ON api.report_sections FOR EACH ROW EXECUTE FUNCTION internal.bump_report_section_version();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.touch_report_of_section()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.position,NEW.title,NEW.description,NEW.content,NEW.section_type,NEW.source_type,NEW.source_revision_id,NEW.source_ref,NEW.frozen_payload)
     IS NOT DISTINCT FROM (OLD.position,OLD.title,OLD.description,OLD.content,OLD.section_type,OLD.source_type,OLD.source_revision_id,OLD.source_ref,OLD.frozen_payload) THEN
    RETURN NULL;
  END IF;
  UPDATE api.report_definitions SET updated_at=now()
   WHERE id=CASE TG_OP WHEN 'DELETE' THEN OLD.report_id ELSE NEW.report_id END AND updated_at<now();
  RETURN NULL;
END $function$;
--> statement-breakpoint
DROP FUNCTION api.add_report_section(uuid, uuid, text, text, text, text);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.add_report_section(p_workspace_id uuid, p_report_id uuid, p_title text, p_description text DEFAULT NULL::text, p_section_type text DEFAULT 'text'::text, p_source_type text DEFAULT 'free_text'::text, p_content jsonb DEFAULT NULL::jsonb, p_position integer DEFAULT NULL::integer)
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
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN (CASE WHEN p_content IS NULL THEN 1 ELSE 0 END) AND 300 THEN
    RAISE EXCEPTION 'invalid section title' USING ERRCODE='SB044';
  END IF;
  IF p_section_type NOT IN ('text','table','chart','file','record_metadata','composite') THEN
    RAISE EXCEPTION 'invalid section type' USING ERRCODE='SB047';
  END IF;
  IF p_source_type NOT IN ('free_text','revision_block','chart_block','table_block','file_object','record_metadata','comparison') THEN
    RAISE EXCEPTION 'invalid source type' USING ERRCODE='SB047';
  END IF;
  SELECT COALESCE(max(position)+1,0) INTO v_pos FROM api.report_sections WHERE report_id=p_report_id;
  IF p_position IS NOT NULL AND p_position BETWEEN 0 AND v_pos - 1 THEN
    v_pos := p_position;
    UPDATE api.report_sections SET position=position+1 WHERE report_id=p_report_id AND position>=v_pos;
  END IF;
  INSERT INTO api.report_sections(
    workspace_id, report_id, position, title, description, section_type, source_type, content,
    created_by_user_id, updated_by_user_id
  ) VALUES(
    p_workspace_id, p_report_id, v_pos, btrim(p_title), p_description, p_section_type, p_source_type, p_content,
    api.current_user_id(), api.current_user_id()
  ) RETURNING * INTO v;
  RETURN v;
END $function$;
--> statement-breakpoint
DROP FUNCTION api.update_report_section(uuid, uuid, text, text, text, integer);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.update_report_section(p_workspace_id uuid, p_section_id uuid, p_title text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_section_type text DEFAULT NULL::text, p_position integer DEFAULT NULL::integer, p_content jsonb DEFAULT NULL::jsonb, p_expected_version integer DEFAULT NULL::integer)
 RETURNS api.report_sections
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v api.report_sections;
BEGIN
 IF p_section_id IS NOT NULL THEN PERFORM internal.assert_object_access('section',p_section_id,'edit'); END IF;
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE='SB033';
  END IF;
  IF p_section_type IS NOT NULL AND p_section_type NOT IN ('text','table','chart','file','record_metadata','composite') THEN
    RAISE EXCEPTION 'invalid section type' USING ERRCODE='SB047';
  END IF;
  SELECT * INTO v FROM api.report_sections WHERE id=p_section_id AND workspace_id=p_workspace_id FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'section not found' USING ERRCODE='SB048'; END IF;
  IF p_expected_version IS NOT NULL AND v.version <> p_expected_version THEN
    RAISE EXCEPTION 'this section was changed by someone else' USING ERRCODE='SB001';
  END IF;
  -- New words for a section with no content of their own put the section back to
  -- its title and text. Only text can be written that way.
  IF p_content IS NULL AND v.content IS NOT NULL AND (p_title IS NOT NULL OR p_description IS NOT NULL)
     AND v.content->>'type' <> 'rich_text' THEN
    RAISE EXCEPTION 'this section holds a %; change its content instead', replace(v.content->>'type','_',' ') USING ERRCODE='SB047';
  END IF;
  UPDATE api.report_sections SET
    title=CASE WHEN p_content IS NOT NULL THEN COALESCE(p_title, title) ELSE COALESCE(NULLIF(p_title,''), title) END,
    description=COALESCE(p_description, description),
    content=CASE WHEN p_content IS NOT NULL THEN p_content WHEN p_title IS NULL AND p_description IS NULL THEN content END,
    section_type=COALESCE(p_section_type, section_type),
    position=COALESCE(p_position, position),
    updated_at=now(),
    updated_by_user_id=api.current_user_id()
  WHERE id=p_section_id AND workspace_id=p_workspace_id RETURNING * INTO v;
  RETURN v;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.add_report_section(uuid, uuid, text, text, text, text, jsonb, integer), api.update_report_section(uuid, uuid, text, text, text, integer, jsonb, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.add_report_section(uuid, uuid, text, text, text, text, jsonb, integer), api.update_report_section(uuid, uuid, text, text, text, integer, jsonb, integer) TO authenticated;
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
      'content',v_sec.content,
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
      CASE WHEN btrim(v_sec.title) <> '' THEN '<h2>'||internal.html_escape(v_sec.title)||'</h2>'||chr(10) ELSE '' END;
    IF btrim(coalesce(v_sec.description,'')) <> '' THEN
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
    'analysisResults', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'blockId', r.block_id, 'status', r.status, 'result', r.result,
        'limits', r.limits, 'engineVersion', r.engine_version, 'error', r.error,
        'addedAfterSubmission', r.added_after_submission, 'recordedAt', r.created_at
      ) ORDER BY r.block_id)
      FROM api.revision_analysis_results r
      WHERE r.revision_id = rev.id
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
        'title', rs.title, 'description', rs.description, 'content', rs.content, 'payload', rs.frozen_payload
      ) ORDER BY rs.position)
      FROM api.report_sections rs WHERE rs.report_id = v.report_id
    ), '[]'::jsonb)
  )
    FROM visible v
    LEFT JOIN sig ON true
    LEFT JOIN api.revisions rev ON rev.id = sig.revision_id
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.create_record_comment(p_record_id uuid, p_target_kind text, p_target jsonb, p_body text, p_mentions text[] DEFAULT ARRAY[]::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_rec api.records;
  v_target jsonb;
  v_id uuid := gen_random_uuid();
  v_row api.comments;
BEGIN IF api.has_capability(api.current_workspace_id(), 'work.comments') IS NOT TRUE THEN RAISE EXCEPTION 'not permitted: needs work.comments' USING ERRCODE = '42501'; END IF; -- capability-guard
  SELECT * INTO v_rec FROM api.records WHERE id = p_record_id;
  IF v_rec.id IS NULL
     OR v_rec.workspace_id IS DISTINCT FROM api.current_workspace_id()
     OR api.claim_probe()->>'role' IS DISTINCT FROM 'authenticated'
     OR api.current_user_id() IS NULL
     OR NOT api.is_workspace_writer(v_rec.workspace_id)
     OR NOT internal.can_access_object('record', v_rec.id, 'view') THEN
    RAISE EXCEPTION 'Notebook comment denied' USING ERRCODE = '42501';
  END IF;
  IF p_body IS NULL OR length(p_body) NOT BETWEEN 1 AND 8000 THEN
    RAISE EXCEPTION 'comment body is required' USING ERRCODE = '22023';
  END IF;
  IF p_target_kind = 'record' THEN
    v_target := '{}'::jsonb;
  ELSIF p_target_kind = 'block' THEN
    IF jsonb_typeof(p_target) IS DISTINCT FROM 'object'
       OR (p_target - 'blockId') <> '{}'::jsonb
       OR coalesce(p_target->>'blockId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'invalid block comment anchor' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM api.blocks b
       WHERE b.id = (p_target->>'blockId')::uuid AND b.record_id = v_rec.id
    ) AND NOT EXISTS (
      SELECT 1 FROM api.report_sections s JOIN api.report_definitions d ON d.id = s.report_id
       WHERE s.id = (p_target->>'blockId')::uuid AND d.record_id = v_rec.id
    ) THEN
      RAISE EXCEPTION 'block is not part of this notebook' USING ERRCODE = 'SB002';
    END IF;
    v_target := jsonb_build_object('blockId', lower(p_target->>'blockId'));
  ELSE
    RAISE EXCEPTION 'a notebook comment is anchored to the notebook or to a block' USING ERRCODE = '22023';
  END IF;

  -- The guard trigger enforces writer access and the archive checks on insert.
  INSERT INTO api.comments (
    id, workspace_id, revision_id, record_id, sheet_instance_id, root_id, parent_id,
    target_kind, target, body, mentions, state, author_user_id
  ) VALUES (
    v_id, v_rec.workspace_id, NULL, v_rec.id, NULL, v_id, NULL,
    p_target_kind, v_target, p_body,
    internal.normalise_mentions(v_rec.workspace_id, p_mentions), 'open',
    api.current_user_id()
  ) RETURNING * INTO v_row;

  PERFORM internal.emit_change_event(
    v_rec.workspace_id, 'comment', v_row.id, 'create', v_rec.id, v_rec.project_id,
    jsonb_build_object(
      'commentId', v_row.id, 'revisionId', NULL, 'threadRootId', v_row.id,
      'parentId', NULL, 'targetKind', p_target_kind, 'state', 'open'
    )
  );

  RETURN jsonb_build_object(
    'id', v_row.id, 'revisionId', NULL, 'rootId', v_row.id, 'parentId', NULL,
    'targetKind', v_row.target_kind, 'target', v_row.target, 'body', v_row.body,
    'mentions', v_row.mentions, 'state', v_row.state,
    'authorUserId', v_row.author_user_id, 'createdAt', v_row.created_at
  );
END
$function$;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('add_report_section', '{"operation":"add_report_section","rpc":"add_report_section","label":"Add a section to a report","description":"Adds a section to a report: at the end, or at `p_position`, counting from 0. `p_description` is Markdown. `p_section_type` is `text` by default; `p_source_type` says where the content comes from (`free_text` by default, `comparison` for a table filled by `compare_report_records`). `p_content` is a notebook block to show instead, as `{\"type\", \"payload\"}`: `rich_text`, `checklist`, `callout`, `file`, `linked_record`, `metric` or `conclusion`. Give its words in the title and description too, which lists and search read; with a block, the title may be empty. Returns the section.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_report_id","type":"uuid","required":true,"nullable":false},{"name":"p_title","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false},{"name":"p_section_type","type":"text","required":false,"nullable":false},{"name":"p_source_type","type":"text","required":false,"nullable":false},{"name":"p_content","type":"jsonb","required":false,"nullable":false},{"name":"p_position","type":"integer","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
