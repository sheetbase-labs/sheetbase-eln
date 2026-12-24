-- Dataset row audits look their own event up by a marker in the payload.
-- Without an index that was a scan of the whole audit log for every row, so
-- importing rows got slower as the workspace history grew.
CREATE INDEX IF NOT EXISTS idx_change_events_audit_marker
  ON api.change_events (workspace_id, (payload->>'auditMutationId'))
  WHERE (payload->>'auditMutationId') IS NOT NULL;
