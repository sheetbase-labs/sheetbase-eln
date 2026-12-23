-- Parquet files are imported like CSV and XLSX: the file record and the reader
-- that parses it may now name the 'parquet' format.
ALTER TABLE api.dataset_import_files DROP CONSTRAINT chk_dataset_import_files_format;
--> statement-breakpoint
ALTER TABLE api.dataset_import_files ADD CONSTRAINT chk_dataset_import_files_format
  CHECK (format = ANY (ARRAY['csv'::text, 'tsv'::text, 'xlsx'::text, 'json'::text, 'parquet'::text]));
--> statement-breakpoint
ALTER TABLE api.parsers DROP CONSTRAINT chk_parsers_format;
--> statement-breakpoint
ALTER TABLE api.parsers ADD CONSTRAINT chk_parsers_format
  CHECK (format = ANY (ARRAY['csv'::text, 'tsv'::text, 'xlsx'::text, 'json'::text, 'parquet'::text]));
--> statement-breakpoint
DO $$
DECLARE
  def text;
BEGIN
  def := pg_get_functiondef('api.create_dataset_import_file(uuid,text,text,bigint,text,text,text,uuid)'::regprocedure);
  def := replace(def, '''xlsx'', ''json'')', '''xlsx'', ''json'', ''parquet'')');
  IF def NOT LIKE '%''parquet''%' THEN
    RAISE EXCEPTION 'create_dataset_import_file format list not found';
  END IF;
  EXECUTE def;
END
$$;
