-- A retired sheet layout could never be brought back: restore_sheet_definition
-- sets it active again, and the guard refused every change to a retired row.
-- Let the one change a restore makes through (retired to active, name and
-- description as they were); anything else on a retired layout stays refused.
CREATE OR REPLACE FUNCTION internal.guard_sheet_definition() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Sheet Definitions cannot be deleted' USING ERRCODE='SB072'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.workspace_id,NEW.key,NEW.created_at,NEW.created_by_user_id) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.key,OLD.created_at,OLD.created_by_user_id) THEN RAISE EXCEPTION 'Sheet Definition identity is immutable' USING ERRCODE='SB072'; END IF;
    IF OLD.lifecycle='retired'
       AND NOT (NEW.lifecycle='active' AND (NEW.name,NEW.description) IS NOT DISTINCT FROM (OLD.name,OLD.description)) THEN
      RAISE EXCEPTION 'retired Sheet Definitions are immutable' USING ERRCODE='SB072';
    END IF;
  END IF;
  RETURN NEW;
END $$;
