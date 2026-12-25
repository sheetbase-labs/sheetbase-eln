-- The values of a record's fields ran together in search results: a material's
-- lot and unit read as "L-54988 units". Each value now stands apart. The words
-- that are indexed, and their order, stay the same.

CREATE OR REPLACE FUNCTION internal.extract_jsonb_text(v jsonb) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    AS $$
DECLARE
  parts text[] := ARRAY[]::text[];
  elem jsonb;
  key text;
  val jsonb;
BEGIN
  IF v IS NULL THEN RETURN ''; END IF;
  CASE jsonb_typeof(v)
    WHEN 'string' THEN
      RETURN v #>> '{}';
    WHEN 'object' THEN
      FOR key, val IN SELECT * FROM jsonb_each(v) LOOP
        IF jsonb_typeof(val) IN ('string', 'object', 'array') THEN
          parts := array_append(parts, nullif(internal.extract_jsonb_text(val), ''));
        END IF;
      END LOOP;
      RETURN array_to_string(parts, ' · ');
    WHEN 'array' THEN
      FOR elem IN SELECT * FROM jsonb_array_elements(v) LOOP
        parts := array_append(parts, internal.extract_jsonb_text(elem));
      END LOOP;
    ELSE
      RETURN '';
  END CASE;
  RETURN array_to_string(parts, ' ');
END;
$$;
--> statement-breakpoint
SELECT internal.search_reindex('record', ARRAY(
  SELECT r.id FROM api.records r WHERE r.kind = 'material'
));
