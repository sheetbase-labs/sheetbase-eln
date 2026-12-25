-- A request form can ask a choice (Priority: High, Normal, Low). The form's
-- options were accepted and then dropped, so a choice field had nothing to pick.
CREATE OR REPLACE FUNCTION api.create_request_model(
  p_key text,
  p_name text,
  p_prefix text,
  p_description text,
  p_fields jsonb,
  p_intro text DEFAULT NULL::text
)
RETURNS api.record_models
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_model api.record_models;
BEGIN
  v_model := api.create_starter_model(
    p_key, p_name, p_prefix, p_description, p_fields, false);
  PERFORM api.set_request_form(p_key, true, p_intro, '{}'::text[]);
  RETURN v_model;
END $function$;
