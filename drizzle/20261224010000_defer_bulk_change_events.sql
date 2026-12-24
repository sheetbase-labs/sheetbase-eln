-- A bulk Dataset commit (an import, an API batch) used to write one change event per
-- row as it went. Each event takes the workspace's sequence row lock, and that lock is
-- held until the transaction ends, so every other write in the workspace that emits an
-- event waited for the whole commit. Waiting requests hold a database connection each,
-- and a large import could use up the pool.
--
-- The bulk functions now queue their events in a per-transaction table and write them
-- together as the last step before the commit, so the lock only covers that short step.
-- Nothing about the events changes: same rows, same payloads, same order, the same
-- sequence numbers handed out under the same lock (so cursor readers still see them in
-- commit order), the same hash chain, written in the same transaction. If writing them
-- fails, the whole transaction rolls back.
CREATE OR REPLACE FUNCTION internal.emit_change_event_id(
  p_workspace_id uuid, p_entity_type text, p_entity_uuid uuid, p_operation text,
  p_record_id uuid DEFAULT NULL::uuid, p_project_id uuid DEFAULT NULL::uuid,
  p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c jsonb; uid text; cid uuid; seq bigint; eid uuid:=gen_random_uuid();
BEGIN c:=api.claim_probe(); IF c IS NULL THEN RETURN NULL; END IF; uid:=c->>'sub'; cid:=NULLIF(c->>'credential_id','')::uuid; IF uid IS NULL AND cid IS NULL THEN RETURN NULL; END IF;
    p_payload:=coalesce(p_payload,'{}'::jsonb)-'sessionId';
    IF c->>'role'='authenticated' AND cid IS NULL THEN
      p_payload:=p_payload||coalesce((SELECT jsonb_build_object('sessionId',s.id)
        FROM internal.session s WHERE s.id=c->>'session_id'
          AND s."userId"=uid AND s."expiresAt">now()),'{}'::jsonb);
    END IF;
    IF current_setting('sheetbase.defer_change_events',true)='on' THEN
      INSERT INTO pg_temp.deferred_change_events(id,workspace_id,entity_type,entity_uuid,operation,record_id,project_id,actor_user_id,actor_credential_id,client_id,payload)
        VALUES(eid,p_workspace_id,p_entity_type,p_entity_uuid,p_operation,p_record_id,p_project_id,uid,cid,c->>'client_id',coalesce(p_payload,'{}'));
      RETURN eid;
    END IF;
    INSERT INTO api.workspace_change_seq
  (workspace_id,last_seq) VALUES(p_workspace_id,1) ON CONFLICT(workspace_id) DO UPDATE SET last_seq=api.workspace_change_seq.last_seq+1,updated_at=now() RETURNING last_seq INTO seq; INSERT INTO api.change_events(id,workspace_id,sequence,entity_type,entity_uuid,operation,record_id,project_id,actor_user_id,actor_credential_id,client_id,payload) VALUES(eid,p_workspace_id,seq,p_entity_type,p_entity_uuid,p_operation,p_record_id,p_project_id,uid,cid,c->>'client_id',coalesce(p_payload,'{}')); PERFORM pg_notify('sheetbase_change',jsonb_build_object('workspace_id',p_workspace_id,'sequence',seq,'id',eid,'entity_type',p_entity_type,'operation',p_operation)::text);
    RETURN eid;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.emit_change_event(
  p_workspace_id uuid, p_entity_type text, p_entity_uuid uuid, p_operation text,
  p_record_id uuid DEFAULT NULL::uuid, p_project_id uuid DEFAULT NULL::uuid,
  p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM internal.emit_change_event_id(p_workspace_id,p_entity_type,p_entity_uuid,p_operation,p_record_id,p_project_id,p_payload);
END $function$;
--> statement-breakpoint
-- Writes the queued events in the order they were queued, then empties the queue.
CREATE OR REPLACE FUNCTION internal.flush_deferred_change_events()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE e record; seq bigint;
BEGIN
  IF to_regclass('pg_temp.deferred_change_events') IS NULL THEN RETURN; END IF;
  FOR e IN SELECT * FROM pg_temp.deferred_change_events ORDER BY n LOOP
    INSERT INTO api.workspace_change_seq(workspace_id,last_seq) VALUES(e.workspace_id,1)
      ON CONFLICT(workspace_id) DO UPDATE SET last_seq=api.workspace_change_seq.last_seq+1,updated_at=now()
      RETURNING last_seq INTO seq;
    INSERT INTO api.change_events(id,workspace_id,sequence,entity_type,entity_uuid,operation,record_id,project_id,actor_user_id,actor_credential_id,client_id,payload)
      VALUES(e.id,e.workspace_id,seq,e.entity_type,e.entity_uuid,e.operation,e.record_id,e.project_id,e.actor_user_id,e.actor_credential_id,e.client_id,e.payload);
    PERFORM pg_notify('sheetbase_change',jsonb_build_object('workspace_id',e.workspace_id,'sequence',seq,'id',e.id,'entity_type',e.entity_type,'operation',e.operation)::text);
  END LOOP;
  DELETE FROM pg_temp.deferred_change_events;
END $function$;
--> statement-breakpoint
-- Safety net: anything still queued when the transaction commits is written then, so a
-- queued event can never be lost.
CREATE OR REPLACE FUNCTION internal.flush_deferred_change_events_at_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_temp.deferred_change_events) THEN
    PERFORM internal.flush_deferred_change_events();
  END IF;
  RETURN NULL;
END $function$;
--> statement-breakpoint
-- Starts queueing events for this transaction. Returns true when this call started it
-- (and so must call end_deferred_change_events); false when a caller already did.
CREATE OR REPLACE FUNCTION internal.begin_deferred_change_events()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('sheetbase.defer_change_events',true)='on' THEN RETURN false; END IF;
  IF to_regclass('pg_temp.deferred_change_events') IS NULL THEN
    CREATE TEMP TABLE deferred_change_events(
      n bigserial PRIMARY KEY, id uuid NOT NULL, workspace_id uuid NOT NULL, entity_type text NOT NULL,
      entity_uuid uuid, operation text NOT NULL, record_id uuid, project_id uuid,
      actor_user_id text, actor_credential_id uuid, client_id text, payload jsonb NOT NULL
    ) ON COMMIT DELETE ROWS;
    CREATE CONSTRAINT TRIGGER deferred_change_events_flush AFTER INSERT ON pg_temp.deferred_change_events
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      EXECUTE FUNCTION internal.flush_deferred_change_events_at_commit();
  END IF;
  PERFORM set_config('sheetbase.defer_change_events','on',true);
  RETURN true;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.end_deferred_change_events(p_started boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_started IS NOT TRUE THEN RETURN; END IF;
  PERFORM set_config('sheetbase.defer_change_events','off',true);
  PERFORM internal.flush_deferred_change_events();
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.emit_change_event_id(uuid,text,uuid,text,uuid,uuid,jsonb),
  internal.flush_deferred_change_events(), internal.flush_deferred_change_events_at_commit(),
  internal.begin_deferred_change_events(), internal.end_deferred_change_events(boolean) FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE
  def text;
  anchor text;
BEGIN
  -- Per-row audit: use the id the emit call returns instead of reading the event back.
  def := pg_get_functiondef('internal.emit_dataset_row_audit(api.datasets,uuid,jsonb,text)'::regprocedure);
  anchor := $q$    PERFORM internal.emit_change_event(p_dataset.workspace_id,'dataset',p_dataset.id,'update',
      owner.record_id,owner.project_id,payload);
    SELECT e.id INTO event_id FROM api.change_events e WHERE e.workspace_id=p_dataset.workspace_id
      AND e.payload->>'auditMutationId'=marker::text AND e.record_id IS NOT DISTINCT FROM owner.record_id;$q$;
  IF position(anchor IN def) = 0 THEN RAISE EXCEPTION 'emit_dataset_row_audit: marker lookup not found'; END IF;
  def := replace(def, anchor, $q$    event_id:=internal.emit_change_event_id(p_dataset.workspace_id,'dataset',p_dataset.id,'update',
      owner.record_id,owner.project_id,payload);$q$);
  EXECUTE def;

  -- One batch of rows (the API batch writer).
  def := pg_get_functiondef('api.commit_dataset_row_batch(uuid,bigint,jsonb,text)'::regprocedure);
  IF position($q$audit_sources jsonb:='[]';$q$ IN def) = 0
     OR position($q$ FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP$q$ IN def) = 0
     OR position($q$ INSERT INTO api.dataset_bulk_commits(workspace_id,dataset_id,actor_user_id$q$ IN def) = 0 THEN
    RAISE EXCEPTION 'commit_dataset_row_batch: anchors not found';
  END IF;
  def := replace(def, $q$audit_sources jsonb:='[]';$q$, $q$audit_sources jsonb:='[]'; deferred boolean:=false;$q$);
  def := replace(def, $q$ FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP$q$,
    $q$ deferred:=internal.begin_deferred_change_events();
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP$q$);
  def := replace(def, $q$ INSERT INTO api.dataset_bulk_commits(workspace_id,dataset_id,actor_user_id$q$,
    $q$ PERFORM internal.end_deferred_change_events(deferred); INSERT INTO api.dataset_bulk_commits(workspace_id,dataset_id,actor_user_id$q$);
  EXECUTE def;

  -- The all-or-nothing batch writer (chunks of 1,000 rows in one transaction).
  def := pg_get_functiondef('api.commit_dataset_row_batch_atomic(uuid,bigint,jsonb,text)'::regprocedure);
  IF position($q$  final_revision bigint;$q$ IN def) = 0
     OR position($q$  chunk_revision := p_expected_dataset_revision;$q$ IN def) = 0
     OR position($q$  -- One durable receipt for the whole atomic request.$q$ IN def) = 0 THEN
    RAISE EXCEPTION 'commit_dataset_row_batch_atomic: anchors not found';
  END IF;
  def := replace(def, $q$  final_revision bigint;$q$, $q$  final_revision bigint;
  deferred boolean := false;$q$);
  def := replace(def, $q$  chunk_revision := p_expected_dataset_revision;$q$, $q$  deferred := internal.begin_deferred_change_events();
  chunk_revision := p_expected_dataset_revision;$q$);
  def := replace(def, $q$  -- One durable receipt for the whole atomic request.$q$, $q$  PERFORM internal.end_deferred_change_events(deferred);
  -- One durable receipt for the whole atomic request.$q$);
  EXECUTE def;

  -- The import: its snapshot and receipt also write events, so queue those too and
  -- write everything once, last.
  def := pg_get_functiondef('api.commit_dataset_import'::regproc);
  IF position($q$  provenance jsonb; source jsonb; row_ids jsonb; contract_gate jsonb;$q$ IN def) = 0
     OR position($q$  committed := api.commit_dataset_row_batch_atomic($q$ IN def) = 0
     OR position($q$  RETURN committed || jsonb_build_object('idempotent', false, 'importId'$q$ IN def) = 0 THEN
    RAISE EXCEPTION 'commit_dataset_import: anchors not found';
  END IF;
  def := replace(def, $q$  provenance jsonb; source jsonb; row_ids jsonb; contract_gate jsonb;$q$,
    $q$  provenance jsonb; source jsonb; row_ids jsonb; contract_gate jsonb; deferred boolean := false;$q$);
  def := replace(def, $q$  committed := api.commit_dataset_row_batch_atomic($q$,
    $q$  deferred := internal.begin_deferred_change_events();
  committed := api.commit_dataset_row_batch_atomic($q$);
  def := replace(def, $q$  RETURN committed || jsonb_build_object('idempotent', false, 'importId'$q$,
    $q$  PERFORM internal.end_deferred_change_events(deferred);
  RETURN committed || jsonb_build_object('idempotent', false, 'importId'$q$);
  EXECUTE def;
END
$$;
