-- The decision (supported, refuted, inconclusive) and its notes are the
-- conclusion of the experiment, and a review checks that one is recorded
-- before it goes for review. Once the record is signed and locked they change
-- only through an amendment.
CREATE OR REPLACE FUNCTION internal.refuse_locked_record_fields() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS NOT NULL
     AND (NEW.reviewer_user_id, NEW.planned_end, NEW.decision, NEW.decision_notes)
         IS DISTINCT FROM
         (OLD.reviewer_user_id, OLD.planned_end, OLD.decision, OLD.decision_notes) THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Plate runs and worklists made for a signed experiment add data to it, so
-- they are refused too. Results arriving on a run that was already linked
-- are not touched: only a new run, or a run pointed at the record.
CREATE OR REPLACE FUNCTION internal.refuse_locked_record_children() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  target uuid;
BEGIN
  IF TG_TABLE_NAME = 'record_aliases' THEN
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
  ELSIF TG_TABLE_NAME IN ('plate_runs', 'plate_worklists') THEN
    IF TG_OP = 'UPDATE' AND NEW.record_id IS NOT DISTINCT FROM OLD.record_id THEN
      RETURN NEW;
    END IF;
    target := NEW.record_id;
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
CREATE TRIGGER plate_runs_locked_record BEFORE INSERT OR UPDATE OF record_id ON api.plate_runs
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_locked_record_children();
--> statement-breakpoint
CREATE TRIGGER plate_worklists_locked_record BEFORE INSERT OR UPDATE OF record_id ON api.plate_worklists
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_locked_record_children();
