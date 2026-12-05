-- Persist per-subscription reconciliation watermarks (replacing the unbounded
-- in-memory settled set), record in-flight delivery claim timestamps for
-- lock-free rate-limit accounting, replace the redundant workspace/sequence
-- index on change_events with a global (sequence, id) index, and add a partial
-- index for cross-workspace due webhook deliveries.

ALTER TABLE api.webhook_subscriptions
  ADD COLUMN IF NOT EXISTS reconciled_through_sequence bigint NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE api.webhook_deliveries
  ADD COLUMN IF NOT EXISTS claimed_at timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_change_events_sequence_id
  ON api.change_events (sequence, id);
--> statement-breakpoint
DROP INDEX IF EXISTS api.idx_change_events_workspace_sequence;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due
  ON api.webhook_deliveries (next_attempt_at)
  WHERE status IN ('pending', 'retrying');
--> statement-breakpoint
-- Advancing the reconciliation cursor is bookkeeping, not a subscription change,
-- so it must not emit a change event (and wake every listening engine).
DROP TRIGGER IF EXISTS change_event_webhook_subscriptions ON api.webhook_subscriptions;
--> statement-breakpoint
CREATE TRIGGER change_event_webhook_subscriptions
  AFTER INSERT OR DELETE ON api.webhook_subscriptions
  FOR EACH ROW EXECUTE FUNCTION internal.trg_change_event_webhook('webhook_subscription');
--> statement-breakpoint
CREATE TRIGGER change_event_webhook_subscriptions_update
  AFTER UPDATE ON api.webhook_subscriptions
  FOR EACH ROW
  WHEN ((to_jsonb(OLD) - 'reconciled_through_sequence') IS DISTINCT FROM (to_jsonb(NEW) - 'reconciled_through_sequence'))
  EXECUTE FUNCTION internal.trg_change_event_webhook('webhook_subscription');
