-- A status written straight to the table cannot skip a review or a signature.
--
-- Every move through the app, the API, the assistant, a pipeline or a token
-- goes through a function that enforces the workflow's rules. The table itself
-- also accepts a direct write of the status column (the data API exposes it),
-- and that write used to skip every rule: a scientist could set an experiment
-- to approved, or a record to a lab's done status, without the review or the
-- signature the workflow asks for.
--
-- This guard applies to the two roles that write through the data API. The
-- functions that move records run as the migrator, and migrations, seeds and
-- administration run as other roles, so none of them is affected. The guard
-- refuses the targets that only a review, an approval or a signature may set,
-- and a done status in a workflow that needs review. A built-in workflow keeps
-- its own rule: an experiment's review statuses are set by its review, and a
-- regulated lab finishes experiments through review.
CREATE FUNCTION internal.trg_record_status_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_workflow jsonb;
  v_target jsonb;
  v_category text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status
     OR current_user NOT IN ('authenticated', 'api_client') THEN
    RETURN NEW;
  END IF;
  v_workflow := internal.resolve_record_workflow(NEW.workspace_id, NEW.kind);
  IF v_workflow IS NULL THEN
    RETURN NEW;
  END IF;
  IF v_workflow ->> 'source' = 'built_in' THEN
    IF NEW.kind = 'experiment' AND NEW.status IN ('in_review', 'returned', 'approved') THEN
      RAISE EXCEPTION 'the review sets this status; submit the notebook for review' USING ERRCODE = 'SB116';
    END IF;
    IF NEW.kind = 'experiment' AND NEW.status = 'completed' AND internal.is_regulated_lab(NEW.workspace_id) THEN
      RAISE EXCEPTION 'this lab finishes experiments through review; submit the notebook for review' USING ERRCODE = 'SB116';
    END IF;
    RETURN NEW;
  END IF;
  SELECT s INTO v_target
    FROM jsonb_array_elements(v_workflow -> 'statuses') s
   WHERE s ->> 'key' = NEW.status;
  IF v_target ->> 'setBy' IN ('review', 'return', 'approval') THEN
    RAISE EXCEPTION 'the review sets this status; send the record for review' USING ERRCODE = 'SB116';
  ELSIF v_target ->> 'setBy' = 'signature' THEN
    RAISE EXCEPTION 'signing sets this status; sign the record' USING ERRCODE = 'SB116';
  END IF;
  v_category := coalesce(v_target ->> 'category', internal.builtin_status_category(NEW.status));
  IF v_category = 'done' AND (v_workflow ->> 'needsReview')::boolean THEN
    RAISE EXCEPTION 'this workflow finishes records through review; send the record for review' USING ERRCODE = 'SB116';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.trg_record_status_guard() OWNER TO migrator;
--> statement-breakpoint
-- Named so it runs after the other BEFORE UPDATE triggers have settled the row.
CREATE TRIGGER zz_record_status_guard BEFORE UPDATE OF status ON api.records
    FOR EACH ROW EXECUTE FUNCTION internal.trg_record_status_guard();
