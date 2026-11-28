-- Reviewer checks, version 2. Three of the six checks never told a reviewer
-- anything: a record cannot be submitted without a title, "at least one block"
-- and "has a file link" only ever raised a warning or an informational note.
-- Version 2 keeps the three that find real problems (column types, formulas
-- the engine can run, formula results that are out of date) and makes the
-- stale-result check blocking, so a result that no longer matches its inputs
-- stops approval. Version 1 stays, so results already recorded still point at
-- the definition that produced them.
INSERT INTO internal.review_check_definitions (definition_key, version, definition, created_at)
VALUES (
  'default-scientific-checks',
  2,
  '{"checks": [{"key": "schema-valid-columns", "rule": {"type": "schema-valid-columns"}, "label": "All scientific columns have valid logical types", "category": "schema", "severity": "blocking"}, {"key": "formula-supported", "rule": {"type": "formula-supported"}, "label": "All formulas are supported", "category": "formula", "severity": "blocking"}, {"key": "formula-no-stale-results", "rule": {"type": "formula-no-stale"}, "label": "No stale formula results", "category": "stale-result", "severity": "blocking"}]}',
  now()
)
ON CONFLICT (definition_key, version) DO NOTHING;
