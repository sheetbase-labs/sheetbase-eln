-- A signed record is locked. The lock held for blocks and custom fields but
-- not for four other ways of changing a locked experiment: its reviewer and
-- planned end, its aliases, and new sheets attached to it. They are refused
-- here, so every path (screen, API, MCP, assistant, SDK) gets the same answer.
CREATE FUNCTION internal.refuse_locked_record_fields() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS NOT NULL
     AND (NEW.reviewer_user_id, NEW.planned_end)
         IS DISTINCT FROM (OLD.reviewer_user_id, OLD.planned_end) THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER records_locked_fields BEFORE UPDATE ON api.records
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_locked_record_fields();
--> statement-breakpoint
CREATE FUNCTION internal.refuse_locked_record_children() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  target uuid;
BEGIN
  IF TG_TABLE_NAME = 'record_aliases' THEN
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
  ELSE
    target := NEW.notebook_record_id;
  END IF;

  IF target IS NOT NULL AND EXISTS (
    SELECT 1 FROM api.records r WHERE r.id = target AND r.locked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER record_aliases_locked_record BEFORE INSERT OR DELETE ON api.record_aliases
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_locked_record_children();
--> statement-breakpoint
CREATE TRIGGER sheet_instances_locked_record BEFORE INSERT ON api.sheet_instances
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_locked_record_children();
