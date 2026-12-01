-- Record workflows: the statuses a kind of record moves through, chosen by
-- the workspace.
--
-- Every status sits in one of five fixed categories (not_started, active,
-- in_review, done, cancelled). The app, the assistant, filters and webhooks
-- ask for the category, so a lab can name, add and order its own statuses
-- without breaking any of them. Review and signing are rules on the workflow
-- (needs_review, needs_signature), not statuses everyone passes through.
--
-- A kind follows its own workflow when it has one, else the workspace default
-- (kind IS NULL), else the built-in workflow for that kind. The built-in
-- workflows are exactly today's statuses and today's review rules, so no
-- workspace changes behaviour and no record is rewritten by this migration:
-- a record's `status` stays the key it has. Signed records keep `locked_at`.
--
-- Samples, materials and files keep their own states: they describe the
-- stock or the file, not the work, and other rules depend on them.
--
-- Who may change a workflow is a settings area, `workflows`, in the roles
-- matrix (Members and roles → Roles and permissions). Owners and admins
-- manage it by default; every other role has none until an owner grants it.
-- Everyone in the workspace can read the workflows, because every list and
-- record page needs the words and categories to draw a status.

CREATE TABLE api.record_workflows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    -- NULL is the workspace default that kinds without their own follow.
    kind text,
    preset text DEFAULT 'custom' NOT NULL,
    needs_review boolean DEFAULT false NOT NULL,
    needs_signature boolean DEFAULT false NOT NULL,
    reason_when_backwards boolean DEFAULT true NOT NULL,
    required_fields text[] DEFAULT '{}'::text[] NOT NULL,
    moved_by text DEFAULT 'editors' NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by_user_id text,
    updated_by_user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT record_workflows_pkey PRIMARY KEY (id),
    CONSTRAINT record_workflows_workspace_fk FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE,
    CONSTRAINT record_workflows_created_by_fk FOREIGN KEY (created_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL,
    CONSTRAINT record_workflows_updated_by_fk FOREIGN KEY (updated_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL,
    CONSTRAINT uq_record_workflows_kind UNIQUE NULLS NOT DISTINCT (workspace_id, kind),
    CONSTRAINT chk_record_workflows_kind CHECK (kind IS NULL OR kind NOT IN ('sample', 'material', 'file')),
    CONSTRAINT chk_record_workflows_preset CHECK (preset IN ('simple', 'reviewed', 'regulated', 'custom')),
    CONSTRAINT chk_record_workflows_signature_needs_review CHECK (NOT needs_signature OR needs_review),
    CONSTRAINT chk_record_workflows_moved_by CHECK (moved_by IN ('editors', 'owner_assignee')),
    CONSTRAINT chk_record_workflows_version CHECK (version > 0)
);
--> statement-breakpoint
ALTER TABLE api.record_workflows OWNER TO migrator;
--> statement-breakpoint
CREATE TABLE api.record_workflow_statuses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    workflow_id uuid NOT NULL,
    -- What records store in `status`. Never changes once records use it;
    -- renaming a status changes `label`.
    key text NOT NULL,
    label text NOT NULL,
    category text NOT NULL,
    position integer NOT NULL,
    -- New records start here. One per workflow.
    is_initial boolean DEFAULT false NOT NULL,
    -- Only this event may put a record in the status: sending for review,
    -- a review returning it, an approval, or a signature.
    set_by text,
    CONSTRAINT record_workflow_statuses_pkey PRIMARY KEY (id),
    CONSTRAINT record_workflow_statuses_workflow_fk FOREIGN KEY (workflow_id) REFERENCES api.record_workflows(id) ON DELETE CASCADE,
    CONSTRAINT record_workflow_statuses_workspace_fk FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE,
    CONSTRAINT uq_record_workflow_statuses_key UNIQUE (workflow_id, key),
    CONSTRAINT chk_record_workflow_statuses_key CHECK (key ~ '^[a-z][a-z0-9_]{0,62}$'),
    CONSTRAINT chk_record_workflow_statuses_label CHECK (length(btrim(label)) BETWEEN 1 AND 60),
    CONSTRAINT chk_record_workflow_statuses_category CHECK (category IN ('not_started', 'active', 'in_review', 'done', 'cancelled')),
    CONSTRAINT chk_record_workflow_statuses_set_by CHECK (set_by IS NULL OR set_by IN ('review', 'return', 'approval', 'signature')),
    CONSTRAINT chk_record_workflow_statuses_initial CHECK (NOT is_initial OR category = 'not_started')
);
--> statement-breakpoint
ALTER TABLE api.record_workflow_statuses OWNER TO migrator;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_record_workflow_statuses_initial ON api.record_workflow_statuses (workflow_id) WHERE is_initial;
--> statement-breakpoint
CREATE INDEX idx_record_workflow_statuses_workspace ON api.record_workflow_statuses (workspace_id);
--> statement-breakpoint
-- A status belongs to its workflow's workspace.
CREATE FUNCTION internal.guard_record_workflow_status_workspace() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM api.record_workflows w
                  WHERE w.id = NEW.workflow_id AND w.workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'a status belongs to its workflow''s workspace' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.guard_record_workflow_status_workspace() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER record_workflow_statuses_workspace BEFORE INSERT OR UPDATE ON api.record_workflow_statuses
    FOR EACH ROW EXECUTE FUNCTION internal.guard_record_workflow_status_workspace();
--> statement-breakpoint

ALTER TABLE api.record_workflows ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE api.record_workflow_statuses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY record_workflows_select ON api.record_workflows FOR SELECT TO authenticated, api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
CREATE POLICY record_workflow_statuses_select ON api.record_workflow_statuses FOR SELECT TO authenticated, api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
-- Read only here. Changes go through the workflow RPCs, which check the
-- `workflows` settings area.
GRANT SELECT ON TABLE api.record_workflows TO authenticated, api_client;
--> statement-breakpoint
GRANT SELECT ON TABLE api.record_workflow_statuses TO authenticated, api_client;
--> statement-breakpoint

-- The category a stored status key means when no workflow names it: today's
-- vocabulary, as `src/lib/status-words.ts` rings it.
CREATE FUNCTION internal.builtin_status_category(p_status text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE lower(btrim(coalesce(p_status, '')))
    WHEN 'draft' THEN 'not_started' WHEN 'planned' THEN 'not_started' WHEN 'scheduled' THEN 'not_started'
    WHEN 'not_started' THEN 'not_started' WHEN 'requested' THEN 'not_started' WHEN 'pending' THEN 'not_started'
    WHEN 'to_do' THEN 'not_started' WHEN 'todo' THEN 'not_started'
    WHEN 'in_progress' THEN 'active' WHEN 'on_hold' THEN 'active' WHEN 'returned' THEN 'active'
    WHEN 'changes_requested' THEN 'active' WHEN 'active' THEN 'active' WHEN 'open' THEN 'active'
    WHEN 'running' THEN 'active' WHEN 'paused' THEN 'active' WHEN 'accepted' THEN 'active' WHEN 'blocked' THEN 'active'
    WHEN 'in_review' THEN 'in_review' WHEN 'under_review' THEN 'in_review' WHEN 'review' THEN 'in_review'
    WHEN 'submitted' THEN 'in_review' WHEN 'awaiting_signature' THEN 'in_review'
    WHEN 'approved' THEN 'done' WHEN 'completed' THEN 'done' WHEN 'complete' THEN 'done' WHEN 'done' THEN 'done'
    WHEN 'published' THEN 'done' WHEN 'validated' THEN 'done' WHEN 'effective' THEN 'done' WHEN 'signed' THEN 'done'
    WHEN 'closed' THEN 'done' WHEN 'released' THEN 'done' WHEN 'archived' THEN 'done'
    WHEN 'cancelled' THEN 'cancelled' WHEN 'canceled' THEN 'cancelled' WHEN 'declined' THEN 'cancelled'
    WHEN 'rejected' THEN 'cancelled' WHEN 'abandoned' THEN 'cancelled' WHEN 'retired' THEN 'cancelled'
    WHEN 'superseded' THEN 'cancelled'
    ELSE NULL
  END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.builtin_status_category(text) OWNER TO migrator;
--> statement-breakpoint

-- Whether a kind moves through a workflow at all.
CREATE FUNCTION internal.record_kind_has_workflow(p_kind text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT p_kind IS NOT NULL AND p_kind NOT IN ('sample', 'material', 'file')
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_kind_has_workflow(text) OWNER TO migrator;
--> statement-breakpoint

-- Whether the workspace's pinned review workflow asks for a signature, as
-- the review does today (`review_workflow_config.workflow`).
CREATE FUNCTION internal.review_requires_signature(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce((
    SELECT (d.definition->>'requiresSignature')::boolean
      FROM internal.review_workflow_definitions d
     WHERE d.definition_key = coalesce(
             (SELECT s.review_workflow_config->>'workflow' FROM api.workspace_settings s
               WHERE s.workspace_id = p_workspace_id),
             'default-scientific-review')
     ORDER BY d.version DESC LIMIT 1), false)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.review_requires_signature(uuid) OWNER TO migrator;
--> statement-breakpoint

-- The built-in workflow for a kind: today's statuses and rules, unchanged.
-- Experiments: a regulated lab finishes only through review (0051), so
-- `completed` is not offered there and review is required.
CREATE FUNCTION internal.builtin_record_workflow(p_workspace_id uuid, p_kind text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_regulated boolean := internal.is_regulated_lab(p_workspace_id);
  v_signature boolean := internal.review_requires_signature(p_workspace_id);
  v_statuses jsonb;
  v_review boolean := false;
BEGIN
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RETURN NULL;
  END IF;
  CASE p_kind
    WHEN 'experiment' THEN
      v_review := v_regulated;
      v_statuses := jsonb_build_array(
        jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true, 'setBy', NULL),
        jsonb_build_object('key', 'in_progress', 'label', 'In progress', 'category', 'active', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'on_hold', 'label', 'On hold', 'category', 'active', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'returned', 'label', 'Returned', 'category', 'active', 'isInitial', false, 'setBy', 'return'),
        jsonb_build_object('key', 'in_review', 'label', 'In review', 'category', 'in_review', 'isInitial', false, 'setBy', 'review'),
        jsonb_build_object('key', 'approved', 'label', 'Approved', 'category', 'done', 'isInitial', false, 'setBy', 'approval'))
        || CASE WHEN v_regulated THEN '[]'::jsonb ELSE jsonb_build_array(
        jsonb_build_object('key', 'completed', 'label', 'Complete', 'category', 'done', 'isInitial', false, 'setBy', NULL)) END;
    WHEN 'report' THEN
      v_statuses := jsonb_build_array(
        jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true, 'setBy', NULL),
        jsonb_build_object('key', 'in_review', 'label', 'In review', 'category', 'in_review', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'approved', 'label', 'Approved', 'category', 'done', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'published', 'label', 'Published', 'category', 'done', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'archived', 'label', 'Archived', 'category', 'done', 'isInitial', false, 'setBy', NULL));
    WHEN 'protocol_template' THEN
      v_statuses := jsonb_build_array(
        jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true, 'setBy', NULL),
        jsonb_build_object('key', 'under_review', 'label', 'In review', 'category', 'in_review', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'active', 'label', 'Active', 'category', 'done', 'isInitial', false, 'setBy', NULL));
    WHEN 'notebook_template' THEN
      v_statuses := jsonb_build_array(
        jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true, 'setBy', NULL),
        jsonb_build_object('key', 'validated', 'label', 'Validated', 'category', 'done', 'isInitial', false, 'setBy', NULL));
    ELSE
      v_statuses := jsonb_build_array(
        jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true, 'setBy', NULL),
        jsonb_build_object('key', 'in_progress', 'label', 'In progress', 'category', 'active', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'on_hold', 'label', 'On hold', 'category', 'active', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'in_review', 'label', 'In review', 'category', 'in_review', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'completed', 'label', 'Complete', 'category', 'done', 'isInitial', false, 'setBy', NULL),
        jsonb_build_object('key', 'cancelled', 'label', 'Cancelled', 'category', 'cancelled', 'isInitial', false, 'setBy', NULL));
  END CASE;
  RETURN jsonb_build_object(
    'id', NULL,
    'kind', p_kind,
    'source', 'built_in',
    'preset', CASE WHEN p_kind = 'experiment' AND v_regulated THEN 'regulated'
                   WHEN p_kind = 'experiment' THEN 'reviewed' ELSE 'custom' END,
    'needsReview', v_review,
    'needsSignature', v_review AND v_signature,
    'reasonWhenBackwards', p_kind = 'experiment',
    'requiredFields', '[]'::jsonb,
    'movedBy', 'editors',
    'version', 0,
    'statuses', (SELECT jsonb_agg(s.value || jsonb_build_object('position', s.ordinality - 1) ORDER BY s.ordinality)
                   FROM jsonb_array_elements(v_statuses) WITH ORDINALITY s));
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.builtin_record_workflow(uuid, text) OWNER TO migrator;
--> statement-breakpoint

-- A stored workflow as JSON, in the same shape as the built-in one.
CREATE FUNCTION internal.record_workflow_json(p_workflow api.record_workflows, p_kind text, p_source text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT jsonb_build_object(
    'id', p_workflow.id,
    'kind', p_kind,
    'source', p_source,
    'preset', p_workflow.preset,
    'needsReview', p_workflow.needs_review,
    'needsSignature', p_workflow.needs_signature,
    'reasonWhenBackwards', p_workflow.reason_when_backwards,
    'requiredFields', to_jsonb(p_workflow.required_fields),
    'movedBy', p_workflow.moved_by,
    'version', p_workflow.version,
    'statuses', coalesce((
      SELECT jsonb_agg(jsonb_build_object('key', s.key, 'label', s.label, 'category', s.category,
               'isInitial', s.is_initial, 'setBy', s.set_by, 'position', s.position)
             ORDER BY s.position, s.key)
        FROM api.record_workflow_statuses s WHERE s.workflow_id = p_workflow.id), '[]'::jsonb))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_workflow_json(api.record_workflows, text, text) OWNER TO migrator;
--> statement-breakpoint

-- The workflow a kind follows in a workspace: its own, else the workspace
-- default, else the built-in one. NULL for kinds with no workflow.
CREATE FUNCTION internal.resolve_record_workflow(p_workspace_id uuid, p_kind text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.record_workflows;
BEGIN
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM api.record_workflows w WHERE w.workspace_id = p_workspace_id AND w.kind = p_kind;
  IF v.id IS NOT NULL THEN
    RETURN internal.record_workflow_json(v, p_kind, 'kind');
  END IF;
  SELECT * INTO v FROM api.record_workflows w WHERE w.workspace_id = p_workspace_id AND w.kind IS NULL;
  IF v.id IS NOT NULL THEN
    RETURN internal.record_workflow_json(v, p_kind, 'workspace');
  END IF;
  RETURN internal.builtin_record_workflow(p_workspace_id, p_kind);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.resolve_record_workflow(uuid, text) OWNER TO migrator;
--> statement-breakpoint

-- The category of a stored status for a kind in a workspace. A status the
-- workflow no longer names (a record kept its key after a status was removed)
-- falls back to the built-in meaning of the key (a protocol template that is
-- `active` is done: it is the version in use), then to active.
CREATE FUNCTION internal.record_status_category(p_workspace_id uuid, p_kind text, p_status text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN NOT internal.record_kind_has_workflow(p_kind) THEN NULL ELSE coalesce(
    (SELECT s.category FROM api.record_workflow_statuses s
       JOIN api.record_workflows w ON w.id = s.workflow_id
      WHERE w.workspace_id = p_workspace_id AND s.key = p_status
        AND (w.kind = p_kind OR (w.kind IS NULL AND NOT EXISTS (
              SELECT 1 FROM api.record_workflows k WHERE k.workspace_id = p_workspace_id AND k.kind = p_kind)))
      LIMIT 1),
    CASE WHEN p_kind = 'protocol_template' AND p_status = 'active' THEN 'done' END,
    internal.builtin_status_category(p_status),
    'active') END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_status_category(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint

-- `status_category` on a record, for reading and filtering through the API:
-- `/records?select=*,status_category&status_category=eq.done`.
CREATE FUNCTION api.status_category(api.records) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT internal.record_status_category($1.workspace_id, $1.kind, $1.status)
$$;
--> statement-breakpoint
ALTER FUNCTION api.status_category(api.records) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.status_category(api.records) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.status_category(api.records) TO authenticated, api_client;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.record_status_category(uuid, text, text) TO authenticated, api_client;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.record_kind_has_workflow(text) TO authenticated, api_client;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.builtin_status_category(text) TO authenticated, api_client;
--> statement-breakpoint

-- The workflow a kind of record follows in the current workspace.
CREATE FUNCTION api.record_workflow(p_kind text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v jsonb;
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_kind, '')), '') IS NULL THEN
    RAISE EXCEPTION 'a record kind is required' USING ERRCODE = '22023';
  END IF;
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RAISE EXCEPTION '% records keep their own states and have no workflow', p_kind USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.model_kinds m WHERE m.record_kind = p_kind)
     AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = v_workspace AND m.key = p_kind) THEN
    RAISE EXCEPTION 'unknown record kind %', p_kind USING ERRCODE = '22023';
  END IF;
  v := internal.resolve_record_workflow(v_workspace, p_kind);
  RETURN v || jsonb_build_object('canManage', api.has_settings_access(v_workspace, 'workflows', 'manage'));
END $$;
--> statement-breakpoint
ALTER FUNCTION api.record_workflow(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.record_workflow(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.record_workflow(text) TO authenticated, api_client;
--> statement-breakpoint

-- `workflows` joins the settings areas a role can be given. The default
-- (internal.settings_access_default) already gives owners and admins manage
-- and every other role none, which is what Gareth asked for.
ALTER TABLE api.settings_access DROP CONSTRAINT chk_settings_access_area;
--> statement-breakpoint
ALTER TABLE api.settings_access ADD CONSTRAINT chk_settings_access_area CHECK (area IN (
      'general', 'ai', 'members', 'signatures', 'clients', 'instruments',
      'integrations', 'storage', 'access', 'audit', 'diagnostics', 'usage', 'backups', 'workflows',
      'work_comments', 'work_records', 'work_experiments', 'work_sheets', 'work_samples', 'work_datasets', 'work_planning', 'work_protocols', 'work_reports', 'work_approvals', 'work_client_sharing', 'work_runs', 'work_parsers'));
--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('record_workflow', '{"operation":"record_workflow","rpc":"record_workflow","label":"Read a record workflow","description":"Returns the workflow a kind of record follows in the workspace: its statuses in order, each with its `key`, `label`, `category` (`not_started`, `active`, `in_review`, `done` or `cancelled`), whether new records start there (`isInitial`) and what alone may set it (`setBy`), and its rules (`needsReview`, `needsSignature`, `reasonWhenBackwards`, `requiredFields`, `movedBy`). `source` says whether it is the kind''s own workflow, the workspace default or the built-in one; `canManage` whether the caller may change it. Samples, materials and files have no workflow. Changes nothing.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
