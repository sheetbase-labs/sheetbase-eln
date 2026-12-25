-- A move puts items in a project as the person who starts it, so it may only
-- name a project they can edit. The screens list only those; this refuses the
-- rest, from any client.
CREATE FUNCTION internal.lab_move_project_editable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_project uuid;
BEGIN
  IF TG_TABLE_NAME = 'lab_moves' THEN
    v_project := NEW.project_id;
  ELSIF NEW.payload->'project'->>'kind' = 'existing' THEN
    v_project := nullif(NEW.payload->'project'->>'id', '')::uuid;
  END IF;

  IF v_project IS NOT NULL AND NOT internal.can_edit_project(v_project) THEN
    RAISE EXCEPTION 'you can''t add to this project' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_project_editable() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER trg_lab_moves_project_editable
  BEFORE INSERT OR UPDATE OF project_id ON api.lab_moves
  FOR EACH ROW EXECUTE FUNCTION internal.lab_move_project_editable();
--> statement-breakpoint
CREATE TRIGGER trg_lab_move_items_project_editable
  BEFORE INSERT ON api.lab_move_items
  FOR EACH ROW EXECUTE FUNCTION internal.lab_move_project_editable();
