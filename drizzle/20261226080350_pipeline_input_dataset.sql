-- An input can name the dataset it usually reads (`inputs[].datasetId`). A run
-- that leaves the input out reads that dataset's newest version, so a pipeline
-- runs from the app, the assistant, MCP or a token without picking one each time.
CREATE OR REPLACE FUNCTION api.pipeline_config_errors(p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_errors jsonb := '[]'::jsonb;
  v_item jsonb;
  v_param jsonb;
  v_input jsonb;
  v_names text[] := '{}'::text[];
  v_targets text[] := '{}'::text[];
  v_actions jsonb := '[]'::jsonb;
  v_runs text;
  v_uses_python boolean := false;
BEGIN
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_array(
      jsonb_build_object('code', 'invalid_shape', 'field', 'configuration', 'message', 'configuration must be an object')
    );
  END IF;
  IF p_config->'configVersion' IS DISTINCT FROM '2'::jsonb THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'unsupported_config_version', 'field', 'configVersion', 'message', 'configVersion must be 2')
    );
  END IF;
  IF coalesce(p_config->>'mode', '') NOT IN ('simple', 'standard', 'advanced') THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_value', 'field', 'mode', 'message', 'mode must be simple, standard or advanced')
    );
  END IF;
  IF p_config ? 'description' AND jsonb_typeof(p_config->'description') NOT IN ('string', 'null') THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_value', 'field', 'description', 'message', 'description must be a string')
    );
  ELSIF jsonb_typeof(p_config->'description') = 'string'
    AND length(p_config->>'description') > 2000 THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_value', 'field', 'description', 'message', 'description must be at most 2000 characters')
    );
  END IF;

  -- parameters (optional; absent means none)
  IF p_config ? 'parameters' AND jsonb_typeof(p_config->'parameters') IS DISTINCT FROM 'array' THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_shape', 'field', 'parameters', 'message', 'parameters must be an array')
    );
  ELSIF p_config ? 'parameters' AND jsonb_array_length(p_config->'parameters') > 50 THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'too_many', 'field', 'parameters', 'message', 'at most 50 parameters are allowed')
    );
  ELSE
    FOR v_param IN SELECT value FROM jsonb_array_elements(p_config->'parameters') LOOP
      IF jsonb_typeof(v_param) <> 'object'
         OR v_param - ARRAY['name','type','required','default','description'] <> '{}'::jsonb
         OR jsonb_typeof(v_param->'name') <> 'string'
         OR v_param->>'name' !~ '^[a-z][a-z0-9_]{0,47}$' THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_shape', 'field', 'parameters', 'message', 'each parameter needs a valid lowercase name')
        );
      ELSIF v_param->>'name' = ANY(v_names) THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'duplicate_name', 'field', 'parameters', 'message', 'parameter name is duplicated: ' || v_param->>'name')
        );
      ELSE
        v_names := array_append(v_names, v_param->>'name');
        IF v_param->>'type' NOT IN ('text','integer','decimal','boolean','date','timestamp') THEN
          v_errors := v_errors || jsonb_build_array(
            jsonb_build_object('code', 'invalid_value', 'field', 'parameters', 'message', 'parameter ' || v_param->>'name' || ' has an unsupported type')
          );
        END IF;
        IF jsonb_typeof(v_param->'required') NOT IN ('boolean', 'null', 'undefined') THEN
          v_errors := v_errors || jsonb_build_array(
            jsonb_build_object('code', 'invalid_value', 'field', 'parameters', 'message', 'parameter ' || v_param->>'name' || ' required must be a boolean')
          );
        END IF;
        IF v_param ? 'default' AND coalesce((v_param->>'required')::boolean, false) THEN
          v_errors := v_errors || jsonb_build_array(
            jsonb_build_object('code', 'invalid_value', 'field', 'parameters', 'message', 'required parameter ' || v_param->>'name' || ' cannot declare a default')
          );
        END IF;
        IF v_param ? 'default' AND v_param->'default' IS NOT NULL AND NOT (
          (v_param->>'type' = 'text' AND jsonb_typeof(v_param->'default') = 'string')
          OR (v_param->>'type' = 'integer' AND jsonb_typeof(v_param->'default') = 'number'
              AND v_param->'default' #>> '{}' ~ '^-?[0-9]+$')
          OR (v_param->>'type' = 'decimal' AND jsonb_typeof(v_param->'default') = 'number')
          OR (v_param->>'type' = 'boolean' AND jsonb_typeof(v_param->'default') = 'boolean')
          OR (v_param->>'type' = 'date' AND jsonb_typeof(v_param->'default') = 'string'
              AND v_param->'default' #>> '{}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
          OR (v_param->>'type' = 'timestamp' AND jsonb_typeof(v_param->'default') = 'string')
        ) THEN
          v_errors := v_errors || jsonb_build_array(
            jsonb_build_object('code', 'invalid_value', 'field', 'parameters', 'message', 'parameter ' || v_param->>'name' || ' default does not match its type')
          );
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- inputs (required: between 0 and 10)
  v_names := '{}'::text[];
  IF NOT p_config ? 'inputs' OR jsonb_typeof(p_config->'inputs') IS DISTINCT FROM 'array' THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_shape', 'field', 'inputs', 'message', 'inputs must be an array')
    );
  ELSIF jsonb_array_length(p_config->'inputs') > 10 THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_shape', 'field', 'inputs', 'message', 'inputs must contain between 0 and 10 entries')
    );
  ELSE
    FOR v_input IN SELECT value FROM jsonb_array_elements(p_config->'inputs') LOOP
      IF jsonb_typeof(v_input) <> 'object'
         OR v_input - ARRAY['name','required','description','schemaId','datasetId'] <> '{}'::jsonb
         OR jsonb_typeof(v_input->'name') <> 'string'
         OR v_input->>'name' = 'previous'
         OR v_input->>'name' !~ '^[a-z][a-z0-9_]{0,47}$' THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_shape', 'field', 'inputs', 'message', 'each input needs a valid lowercase name')
        );
      ELSIF v_input ? 'schemaId' AND NOT (
            jsonb_typeof(v_input->'schemaId') = 'string'
            AND v_input->>'schemaId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_value', 'field', 'inputs', 'message', 'input ' || coalesce(v_input->>'name', '') || ' schemaId must be a Dataset Schema id')
        );
      ELSIF v_input ? 'datasetId' AND NOT (
            jsonb_typeof(v_input->'datasetId') = 'string'
            AND v_input->>'datasetId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_value', 'field', 'inputs', 'message', 'input ' || coalesce(v_input->>'name', '') || ' datasetId must be a Dataset id')
        );
      ELSIF v_input->>'name' = ANY(v_names) THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'duplicate_name', 'field', 'inputs', 'message', 'input name is duplicated: ' || v_input->>'name')
        );
      ELSE
        v_names := array_append(v_names, v_input->>'name');
      END IF;
    END LOOP;
  END IF;

  -- steps: one ordered list of every kind
  v_names := '{}'::text[];
  IF jsonb_typeof(p_config->'steps') IS DISTINCT FROM 'array' THEN
    v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_shape','field','steps','message','steps must be an array'));
  ELSIF jsonb_array_length(p_config->'steps') > 50 THEN
    v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','too_many','field','steps','message','A version holds at most 50 steps.'));
  ELSE
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_config->'steps') LOOP
      v_runs := NULL;
      IF jsonb_typeof(v_item) = 'object' THEN
        SELECT k.runs INTO v_runs FROM internal.pipeline_step_kinds k WHERE k.kind = v_item->>'kind';
      END IF;
      IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
        OR coalesce(v_item->>'name','') !~ '^[a-z][a-z0-9_]{0,47}$'
        OR v_item->>'name' = 'previous' THEN
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','Each step needs a lowercase identifier'));
        CONTINUE;
      END IF;
      IF v_item->>'name' = ANY(v_names) THEN
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','duplicate_name','field','steps','message','Step names must be unique'));
      END IF;
      v_names := array_append(v_names, v_item->>'name');
      IF v_runs IS NULL THEN
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','unsupported_language','field','steps','message','Step ' || (v_item->>'name') || ' has a kind this version cannot run.'));
        CONTINUE;
      END IF;
      IF v_item ? 'note' AND (jsonb_typeof(v_item->'note') IS DISTINCT FROM 'string' OR length(v_item->>'note') > 500) THEN
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','A step note is at most 500 characters.'));
      END IF;
      IF v_item ? 'onlyIfRows' AND (v_runs NOT IN ('sql','python','plugin','web_call') OR jsonb_typeof(v_item->'onlyIfRows') IS DISTINCT FROM 'boolean') THEN
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','Only a step that gives rows can be skipped when the step before it gave none.'));
      END IF;
      IF v_runs IN ('sql','python') THEN
        IF jsonb_typeof(v_item->'statement') IS DISTINCT FROM 'string'
          OR length(btrim(v_item->>'statement')) NOT BETWEEN 1 AND 20000 THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','Step code must contain 1–20000 characters'));
        END IF;
        IF v_runs = 'python' THEN
          v_uses_python := true;
        END IF;
      ELSIF v_runs = 'plugin' THEN
        IF jsonb_typeof(v_item->'plugin') IS DISTINCT FROM 'object'
          OR coalesce(v_item->'plugin'->>'operation','') !~ '^plugin\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$'
          OR jsonb_typeof(v_item->'plugin'->'arguments') IS DISTINCT FROM 'object' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','A plugin step needs the plugin step it runs and its settings.'));
        END IF;

      ELSIF v_runs = 'web_call' THEN
        IF jsonb_typeof(v_item->'webCall') IS DISTINCT FROM 'object'
          OR coalesce(v_item->'webCall'->>'connection','') !~ '^[a-z][a-z0-9-]{0,48}$'
          OR coalesce(v_item->'webCall'->>'method','') NOT IN ('GET','POST')
          OR coalesce(v_item->'webCall'->>'path','') !~ '^/[^\s]*$'
          OR length(v_item->'webCall'->>'path') > 2000 THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','A web call step needs a connection, a method (GET or POST) and a path that starts with /.'));
        ELSIF v_item->'webCall' ? 'secret'
          AND coalesce(v_item->'webCall'->>'secret','') !~ '^[A-Za-z][A-Za-z0-9_]{0,48}$' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','A web call secret is named by letters, digits and _.'));
        ELSIF v_item->'webCall' ? 'itemsPath'
          AND coalesce(v_item->'webCall'->>'itemsPath','') !~ '^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','Where the rows are in the answer is a path such as data.items.'));
        ELSIF v_item->'webCall'->>'method' = 'GET' AND v_item->'webCall' ? 'body' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','A GET web call sends no body.'));
        END IF;
      ELSIF v_runs = 'ask' THEN
        IF jsonb_typeof(v_item->'ask') IS DISTINCT FROM 'object'
          OR jsonb_typeof(v_item->'ask'->'fields') IS DISTINCT FROM 'array'
          OR jsonb_array_length(v_item->'ask'->'fields') > 20
          OR jsonb_typeof(v_item->'ask'->'askedUserIds') IS DISTINCT FROM 'array'
          OR jsonb_array_length(v_item->'ask'->'askedUserIds') NOT BETWEEN 1 AND 50 THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_shape','field','steps','message','An ask step needs a form of up to 20 fields and 1 to 50 people to ask.'));
        END IF;
      ELSIF v_runs = 'action' THEN
        IF jsonb_typeof(v_item->'action') IS DISTINCT FROM 'object' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_shape','field','steps','message','An action step needs the action it does.'));
        ELSE
          v_actions := v_actions || jsonb_build_array((v_item->'action') || jsonb_build_object('name', v_item->>'name'));
        END IF;
      ELSIF v_runs = 'notify' THEN
        IF jsonb_typeof(v_item->'notify') IS DISTINCT FROM 'object'
          OR coalesce(v_item->'notify'->>'subscriptionId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_value','field','steps','message','Choose a webhook destination'));
        ELSIF v_item->'notify'->>'subscriptionId' = ANY(v_targets) THEN
          v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','duplicate_name','field','steps','message','Webhook destinations must be unique'));
        ELSE
          v_targets := array_append(v_targets, v_item->'notify'->>'subscriptionId');
          IF v_item->'notify' ? 'payload' AND jsonb_typeof(v_item->'notify'->'payload') IS DISTINCT FROM 'object' THEN
            v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','invalid_shape','field','steps','message','The webhook details must be a JSON object.'));
          END IF;
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- output
  IF jsonb_typeof(p_config->'output') IS DISTINCT FROM 'object' THEN
    v_errors := v_errors || jsonb_build_array(
      jsonb_build_object('code', 'invalid_shape', 'field', 'output', 'message', 'output must be an object')
    );
  ELSE
    IF coalesce(p_config->'output'->>'mode','') NOT IN ('create', 'append', 'none') THEN
      v_errors := v_errors || jsonb_build_array(
        jsonb_build_object('code', 'invalid_value', 'field', 'output.mode', 'message', 'output mode must be create, append or none')
      );
    END IF;
    IF p_config->'output'->>'mode' = 'create' THEN
      BEGIN
        PERFORM (p_config->'output'->>'schemaVersionId')::uuid;
        IF p_config->'output'->>'schemaVersionId' IS NULL THEN RAISE invalid_text_representation; END IF;
      EXCEPTION WHEN others THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_value', 'field', 'output.schemaVersionId', 'message', 'create output requires a valid Dataset Schema Version id')
        );
      END;
      IF jsonb_typeof(p_config->'output'->'datasetName') IS DISTINCT FROM 'string'
         OR length(btrim(p_config->'output'->>'datasetName')) NOT BETWEEN 1 AND 200 THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_value', 'field', 'output.datasetName', 'message', 'create output requires a dataset name')
        );
      END IF;
    END IF;
    IF p_config->'output'->>'mode' = 'append' THEN
      BEGIN
        PERFORM (p_config->'output'->>'datasetId')::uuid;
        IF p_config->'output'->>'datasetId' IS NULL THEN RAISE invalid_text_representation; END IF;
      EXCEPTION WHEN others THEN
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('code', 'invalid_value', 'field', 'output.datasetId', 'message', 'append output requires a valid Dataset id')
        );
      END;
    END IF;
    IF p_config->'output'->>'mode' <> 'none' AND (jsonb_typeof(p_config->'output'->'datasetLabel') IS DISTINCT FROM 'string'
       OR length(btrim(p_config->'output'->>'datasetLabel')) NOT BETWEEN 1 AND 200) THEN
      v_errors := v_errors || jsonb_build_array(
        jsonb_build_object('code', 'invalid_value', 'field', 'output.datasetLabel', 'message', 'output requires a Dataset Version label')
      );
    END IF;
    IF jsonb_typeof(p_config->'output'->'fieldMapping') NOT IN ('object', 'null') THEN
      v_errors := v_errors || jsonb_build_array(
        jsonb_build_object('code', 'invalid_shape', 'field', 'output.fieldMapping', 'message', 'fieldMapping must be an object or null')
      );
    END IF;
  END IF;

  IF v_uses_python
     AND coalesce(p_config->>'pythonRuntime','') !~ '^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$' THEN
    v_errors := v_errors || jsonb_build_array(jsonb_build_object('code','missing_required','field','pythonRuntime','message','Choose an available Python runtime before saving.'));
  END IF;
  IF jsonb_array_length(v_actions) > 0 THEN
    v_errors := v_errors || internal.pipeline_action_errors(v_actions);
  END IF;
  v_errors := v_errors || internal.pipeline_more_output_errors(p_config);
  v_errors := v_errors || internal.pipeline_include_errors(p_config);
  RETURN v_errors;
END;
$function$;
--> statement-breakpoint
CREATE FUNCTION internal.pipeline_run_inputs(p_version_id uuid, p_given jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_object_agg(i.value->>'name', latest.id), '{}'::jsonb)
         || coalesce(p_given, '{}'::jsonb)
    FROM api.pipeline_definition_versions v
    CROSS JOIN LATERAL jsonb_array_elements(v.configuration->'inputs') i
    CROSS JOIN LATERAL (
      SELECT dv.id FROM api.dataset_versions dv
        JOIN api.datasets d ON d.id = dv.dataset_id
       WHERE d.id = (i.value->>'datasetId')::uuid
         AND d.workspace_id = v.workspace_id
       ORDER BY dv.created_at DESC, dv.id DESC LIMIT 1
    ) latest
   WHERE v.id = p_version_id AND v.workspace_id = api.current_workspace_id()
     AND i.value ? 'datasetId'
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.pipeline_run_inputs(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.run_pipeline(p_pipeline_key text, p_parameters jsonb DEFAULT '{}'::jsonb, p_input_versions jsonb DEFAULT '{}'::jsonb)
 RETURNS api.pipeline_runs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_definition api.pipeline_definitions;
  v_version_id uuid;
BEGIN
  IF v_workspace_id IS NULL OR api.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'a person must start a pipeline run' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_definition FROM api.pipeline_definitions
   WHERE workspace_id = v_workspace_id AND key = p_pipeline_key;
  IF v_definition.id IS NULL THEN
    RAISE EXCEPTION 'pipeline not found' USING ERRCODE = 'SB036';
  END IF;
  SELECT v.id INTO v_version_id FROM api.pipeline_definition_versions v
   WHERE v.definition_id = v_definition.id AND v.lifecycle = 'published'
   ORDER BY v.version DESC LIMIT 1;
  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'only published Pipeline versions can be run' USING ERRCODE = 'SB072';
  END IF;
  RETURN api.start_pipeline_run(
    v_workspace_id, v_version_id, 'manual',
    coalesce(p_parameters, '{}'::jsonb), internal.pipeline_run_inputs(v_version_id, p_input_versions),
    NULL, NULL, NULL);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.run_pipeline_version(p_version_id uuid, p_parameters jsonb DEFAULT '{}'::jsonb, p_input_versions jsonb DEFAULT '{}'::jsonb)
 RETURNS api.pipeline_runs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
BEGIN
  IF v_workspace_id IS NULL OR api.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'a person must start a pipeline run' USING ERRCODE = '42501';
  END IF;
  RETURN api.start_pipeline_run(
    v_workspace_id, p_version_id, 'manual',
    coalesce(p_parameters, '{}'::jsonb), internal.pipeline_run_inputs(p_version_id, p_input_versions),
    NULL, NULL, NULL);
END $function$;
