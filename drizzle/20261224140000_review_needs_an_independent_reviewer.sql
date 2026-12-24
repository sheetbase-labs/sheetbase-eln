-- A notebook can't wait for a review that its author alone would give when the
-- lab or the project asks for an independent reviewer: signing refuses the
-- author, so it would wait forever. Refuse it when it is submitted, so the
-- app, assistant, MCP and API all say so at the start.
CREATE OR REPLACE FUNCTION internal.refuse_self_only_review() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'api', 'internal'
AS $$
DECLARE
  v_project_requires boolean;
BEGIN
  IF NEW.submitted_by_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.assigned_reviewer_user_ids) r
             WHERE r IS DISTINCT FROM NEW.submitted_by_user_id) THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(p.require_independent_reviewer, false) INTO v_project_requires
    FROM api.records rec
    LEFT JOIN api.projects p ON p.id = rec.project_id
    WHERE rec.id = NEW.record_id;
  IF coalesce(v_project_requires, false) OR internal.is_regulated_lab(NEW.workspace_id) THEN
    RAISE EXCEPTION 'This lab needs a reviewer other than the author, so you can''t be the only reviewer. Add someone else as reviewer, then submit again.'
      USING ERRCODE = 'SB008';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION internal.refuse_self_only_review() OWNER TO migrator;

CREATE TRIGGER review_needs_independent_reviewer
  BEFORE INSERT ON api.review_submissions
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_self_only_review();
