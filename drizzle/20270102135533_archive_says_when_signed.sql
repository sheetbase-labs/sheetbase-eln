-- Archiving a signed record is refused by row security, which hides it from the
-- row lock, so the caller was told it did not exist. The rule stays; the reason
-- is now the one every other refused change to a signed record gives.
CREATE OR REPLACE FUNCTION api.archive_record(p_record_id uuid, p_expected_metadata_version integer) RETURNS api.records
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_row "api"."records";
BEGIN
  SELECT * INTO v_row FROM "api"."records" WHERE id = p_record_id FOR UPDATE;
  IF v_row IS NULL THEN
    IF EXISTS (SELECT 1 FROM "api"."records" WHERE id = p_record_id AND locked_at IS NOT NULL) THEN
      RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
    END IF;
    RAISE EXCEPTION 'record not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF v_row.metadata_version <> p_expected_metadata_version THEN
    RAISE EXCEPTION 'metadata version mismatch: expected %, got %',
      p_expected_metadata_version, v_row.metadata_version USING ERRCODE = 'SB001';
  END IF;

  UPDATE "api"."records"
    SET archived_at = now(),
        metadata_version = v_row.metadata_version + 1,
        updated_by_user_id = "api"."current_user_id"()
    WHERE id = p_record_id
    RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;
