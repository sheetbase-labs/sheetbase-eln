-- Giving a booking, dataset, instrument or pipeline its next display id used to lock
-- the workspace's row (FOR UPDATE) until the transaction ended. Any transaction that
-- had inserted a row carrying the workspace id holds a shared lock on that same row
-- until it ends, so booking a room or adding a dataset waited for every bulk import
-- in the workspace to finish. The numbers are still handed out one at a time per
-- kind, but under a transaction advisory lock of their own, which nothing else takes.
DO $$
DECLARE
  fn text;
  def text;
  patched text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'internal.assign_calendar_display_id()',
    'internal.assign_dataset_display_id()',
    'internal.assign_instrument_display_id()',
    'internal.assign_pipeline_display_id()'
  ] LOOP
    def := pg_get_functiondef(fn::regprocedure);
    patched := regexp_replace(
      def,
      'PERFORM\s+1\s+FROM\s+api\.workspaces\s+WHERE\s+id\s*=\s*NEW\.workspace_id\s+FOR\s+UPDATE\s*;',
      format('PERFORM pg_advisory_xact_lock(hashtextextended(%L || NEW.workspace_id::text, 0));', fn || ':'));
    IF patched = def THEN
      RAISE EXCEPTION '% does not lock the workspace row the way this migration expects', fn;
    END IF;
    EXECUTE patched;
  END LOOP;
END
$$;
