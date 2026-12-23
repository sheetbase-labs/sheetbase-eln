-- A chart can read a sheet of its own notebook. The chart stores the sheet's id
-- under `datasetId` and marks it with `sourceKind: 'sheet'`, but the source
-- check treated every `datasetId` as a dataset. No dataset has that id, so the
-- frozen revision of a notebook that charts its own sheet could not be read by
-- anyone: its review said "Revision not found" and could not be withdrawn.
-- A `datasetId` marked as a sheet is now checked as a sheet. Revisions already
-- frozen are fixed by the same change, since they are read through this check.

CREATE OR REPLACE FUNCTION internal.sources_readable(p_payload jsonb) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
DECLARE reference jsonb; kind text; id uuid; has_sheet boolean;
BEGIN
  IF p_payload IS NULL THEN RETURN true; END IF;
  has_sheet:=jsonb_path_exists(p_payload,'strict $.** ? (@.sourceKind == "sheet")');
  FOR reference IN SELECT value FROM jsonb_path_query(p_payload,'strict $.** ? (@.type() == "object").keyvalue() ? (@.key == "datasetId" || @.key == "dataset_id" || @.key == "recordId" || @.key == "record_id" || @.key == "datasetVersionId" || @.key == "dataset_version_id")') value LOOP
    IF reference->'value'='null'::jsonb THEN CONTINUE; END IF;
    IF reference->>'value' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
    id:=(reference->>'value')::uuid;
    kind:=CASE WHEN reference->>'key' IN ('datasetId','dataset_id') THEN 'dataset' WHEN reference->>'key' IN ('recordId','record_id') THEN 'record' ELSE 'dataset_version' END;
    -- `keyvalue()` names the object a key came from by `id`; find that object's
    -- sibling `sourceKind` so a sheet is not looked up as a dataset.
    IF kind='dataset' AND has_sheet AND EXISTS (
      SELECT 1 FROM jsonb_path_query(p_payload,'strict $.** ? (@.type() == "object")') holder
       WHERE holder->>'sourceKind'='sheet' AND holder->>(reference->>'key')=reference->>'value'
    ) THEN kind:='instance'; END IF;
    IF NOT internal.can_access_object(kind,id,'view') THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $_$;
