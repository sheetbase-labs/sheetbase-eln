-- The choices a project offers for its modality and stage, kept per lab.
-- They were fixed lists for gene and cell therapy; now each lab edits its own.
-- A lab that has not chosen yet gets a general default from the app.
ALTER TABLE api.workspace_settings
  ADD COLUMN project_choices jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint

-- Labs that already exist keep the lists they had, so nothing changes under them.
UPDATE api.workspace_settings
   SET project_choices = jsonb_build_object(
     'modalities', jsonb_build_array('AAV', 'AAV9', 'AAV8', 'AAV5', 'Lentiviral vector', 'CAR-T', 'Cell bank', 'Plasmid', 'Platform'),
     'stages', jsonb_build_array('Feasibility', 'Process development', 'Analytical development', 'Tech transfer', 'QC'))
 WHERE project_choices = '{}'::jsonb;
--> statement-breakpoint

-- NULL leaves a list as it is; an empty list goes back to the default.
CREATE FUNCTION api.update_project_choices(p_workspace_id uuid, p_modalities text[] DEFAULT NULL, p_stages text[] DEFAULT NULL) RETURNS api.workspace_settings
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.workspace_settings;
  v_modalities jsonb;
  v_stages jsonb;
  v_item text;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR NOT api.has_settings_access(p_workspace_id, 'general', 'manage') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  FOR v_item IN SELECT unnest(coalesce(p_modalities, ARRAY[]::text[]) || coalesce(p_stages, ARRAY[]::text[])) LOOP
    IF v_item IS NULL OR length(btrim(v_item)) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'each choice must be 1 to 60 characters' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF cardinality(coalesce(p_modalities, ARRAY[]::text[])) > 40
     OR cardinality(coalesce(p_stages, ARRAY[]::text[])) > 40 THEN
    RAISE EXCEPTION 'at most 40 choices in a list' USING ERRCODE = '22023';
  END IF;
  IF p_modalities IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(x ORDER BY first_at), '[]'::jsonb) INTO v_modalities
      FROM (SELECT btrim(t.item) AS x, min(t.ord) AS first_at
              FROM unnest(p_modalities) WITH ORDINALITY AS t(item, ord) GROUP BY btrim(t.item)) d;
  END IF;
  IF p_stages IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(x ORDER BY first_at), '[]'::jsonb) INTO v_stages
      FROM (SELECT btrim(t.item) AS x, min(t.ord) AS first_at
              FROM unnest(p_stages) WITH ORDINALITY AS t(item, ord) GROUP BY btrim(t.item)) d;
  END IF;
  INSERT INTO api.workspace_settings (workspace_id, created_by_user_id)
  VALUES (p_workspace_id, api.current_user_id())
  ON CONFLICT (workspace_id) DO NOTHING;
  UPDATE api.workspace_settings
     SET project_choices = project_choices
           || CASE WHEN v_modalities IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('modalities', v_modalities) END
           || CASE WHEN v_stages IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('stages', v_stages) END,
         updated_at = now()
   WHERE workspace_id = p_workspace_id
  RETURNING * INTO v;
  PERFORM internal.emit_change_event(v.workspace_id, 'workspace_settings', v.workspace_id, 'update', NULL, NULL,
    jsonb_build_object('effect', 'project_choices', 'projectChoices', v.project_choices));
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_project_choices(uuid, text[], text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_project_choices(uuid, text[], text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_project_choices(uuid, text[], text[]) TO authenticated;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES ('workspace.project_choices.changed')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES ('workspace.project_choices.changed')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_project_choices', '{"operation":"update_project_choices","rpc":"update_project_choices","label":"Change the project choices","description":"The lists a project picks its modality and stage from, each up to 40 choices of 1 to 60 characters. Leave a list out to keep it; an empty list goes back to the default. Needs to manage General settings. Returns the settings. Sends `workspace.project_choices.changed`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_modalities","type":"text[]","required":false,"nullable":false},{"name":"p_stages","type":"text[]","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
