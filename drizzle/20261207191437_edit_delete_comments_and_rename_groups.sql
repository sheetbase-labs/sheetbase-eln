-- Edit and delete your own comments; rename a group.
--
-- A comment keeps its place in the thread when it is deleted: the words are
-- replaced and `deleted_at` says when, so replies under it still make sense and
-- the change feed keeps the record that it happened. An edit keeps the thread
-- and says when the words last changed (`edited_at`).

ALTER TABLE api.comments
    ADD COLUMN edited_at timestamp with time zone,
    ADD COLUMN deleted_at timestamp with time zone,
    ADD COLUMN deleted_by_user_id text;
--> statement-breakpoint
ALTER TABLE api.comments
    ADD CONSTRAINT comments_deleted_by_user_id_fkey FOREIGN KEY (deleted_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL;
--> statement-breakpoint

CREATE FUNCTION api.edit_comment(p_comment_id uuid, p_body text, p_mentions text[] DEFAULT ARRAY[]::text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_claims jsonb;
  v_workspace uuid;
  v_actor text;
  v_row api.comments;
  v_project uuid;
BEGIN
  PERFORM internal.assert_object_access('comment', p_comment_id, 'view');
  v_claims := api.claim_probe();
  v_workspace := nullif(v_claims->>'workspace_id', '')::uuid;
  v_actor := nullif(v_claims->>'sub', '');
  IF v_workspace IS NULL OR v_actor IS NULL
     OR (v_claims->>'role') <> 'authenticated'
     OR NOT api.is_workspace_writer(v_workspace) THEN
    RAISE EXCEPTION 'record denied' USING ERRCODE = '42501';
  END IF;
  IF p_body IS NULL OR length(btrim(p_body)) NOT BETWEEN 1 AND 8000 THEN
    RAISE EXCEPTION 'comment body is required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM api.comments WHERE id = p_comment_id AND workspace_id = v_workspace FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'record denied' USING ERRCODE = '42501';
  END IF;
  IF v_row.author_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the person who wrote a comment can change it.' USING ERRCODE = '42501';
  END IF;
  IF v_row.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'The comment was deleted.' USING ERRCODE = 'SB003';
  END IF;

  SELECT project_id INTO v_project FROM api.records WHERE id = v_row.record_id;
  IF v_row.revision_id IS NULL AND v_row.sheet_instance_id IS NOT NULL THEN
    SELECT project_id INTO v_project FROM api.sheet_instances WHERE id = v_row.sheet_instance_id;
  END IF;

  UPDATE api.comments
     SET body = btrim(p_body), mentions = internal.normalise_mentions(v_workspace, p_mentions),
         edited_at = clock_timestamp(), updated_at = clock_timestamp()
   WHERE id = v_row.id
  RETURNING * INTO v_row;

  PERFORM internal.emit_change_event(
    v_workspace, 'comment', v_row.id, 'update', v_row.record_id, v_project,
    jsonb_build_object(
      'sheetInstanceId', v_row.sheet_instance_id, 'commentId', v_row.id, 'revisionId', v_row.revision_id,
      'threadRootId', v_row.root_id, 'parentId', v_row.parent_id, 'targetKind', v_row.target_kind,
      'state', v_row.state
    )
  );

  RETURN jsonb_build_object(
    'sheetInstanceId', v_row.sheet_instance_id, 'id', v_row.id, 'revisionId', v_row.revision_id,
    'rootId', v_row.root_id, 'parentId', v_row.parent_id, 'targetKind', v_row.target_kind,
    'target', v_row.target, 'body', v_row.body, 'mentions', v_row.mentions,
    'state', v_row.state, 'authorUserId', v_row.author_user_id,
    'createdAt', v_row.created_at, 'editedAt', v_row.edited_at
  );
END;
$$;
--> statement-breakpoint

CREATE FUNCTION api.delete_comment(p_comment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_claims jsonb;
  v_workspace uuid;
  v_actor text;
  v_row api.comments;
  v_project uuid;
BEGIN
  PERFORM internal.assert_object_access('comment', p_comment_id, 'view');
  v_claims := api.claim_probe();
  v_workspace := nullif(v_claims->>'workspace_id', '')::uuid;
  v_actor := nullif(v_claims->>'sub', '');
  IF v_workspace IS NULL OR v_actor IS NULL
     OR (v_claims->>'role') <> 'authenticated'
     OR NOT api.is_workspace_writer(v_workspace) THEN
    RAISE EXCEPTION 'record denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM api.comments WHERE id = p_comment_id AND workspace_id = v_workspace FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'record denied' USING ERRCODE = '42501';
  END IF;
  IF v_row.author_user_id IS DISTINCT FROM v_actor
     AND NOT api.has_capability(v_workspace, 'workspace.admin') THEN
    RAISE EXCEPTION 'Only the person who wrote a comment, or a workspace administrator, can delete it.' USING ERRCODE = '42501';
  END IF;
  IF v_row.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_row.id, 'deletedAt', v_row.deleted_at);
  END IF;

  SELECT project_id INTO v_project FROM api.records WHERE id = v_row.record_id;
  IF v_row.revision_id IS NULL AND v_row.sheet_instance_id IS NOT NULL THEN
    SELECT project_id INTO v_project FROM api.sheet_instances WHERE id = v_row.sheet_instance_id;
  END IF;

  UPDATE api.comments
     SET body = 'This comment was deleted.', mentions = ARRAY[]::text[],
         deleted_at = clock_timestamp(), deleted_by_user_id = v_actor, updated_at = clock_timestamp()
   WHERE id = v_row.id
  RETURNING * INTO v_row;

  PERFORM internal.emit_change_event(
    v_workspace, 'comment', v_row.id, 'delete', v_row.record_id, v_project,
    jsonb_build_object(
      'sheetInstanceId', v_row.sheet_instance_id, 'commentId', v_row.id, 'revisionId', v_row.revision_id,
      'threadRootId', v_row.root_id, 'parentId', v_row.parent_id, 'targetKind', v_row.target_kind,
      'deletedByUserId', v_actor
    )
  );

  RETURN jsonb_build_object('id', v_row.id, 'deletedAt', v_row.deleted_at);
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.edit_comment(uuid, text, text[]) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION api.delete_comment(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.edit_comment(uuid, text, text[]) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_comment(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.edit_comment(uuid, text, text[]) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_comment(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.rename_workspace_group(p_group_id uuid, p_name text) RETURNS api.workspace_groups
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_name text := btrim(p_name);
  v api.workspace_groups;
BEGIN
  IF NOT api.has_settings_access(api.current_workspace_id(), 'members', 'manage')
     OR NOT EXISTS (SELECT 1 FROM api.workspace_groups WHERE id = p_group_id AND workspace_id = api.current_workspace_id()) THEN
    RAISE EXCEPTION 'Workspace administrator required' USING ERRCODE = '42501';
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'A group name is 1 to 120 characters.' USING ERRCODE = '22023';
  END IF;
  UPDATE api.workspace_groups SET name = v_name WHERE id = p_group_id RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.rename_workspace_group(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.rename_workspace_group(uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.rename_workspace_group(uuid, text) TO authenticated;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('comment.edited'), ('comment.deleted'), ('workspace.group.renamed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('comment.edited'), ('comment.deleted'), ('workspace.group.renamed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('edit_comment', '{"operation":"edit_comment","rpc":"edit_comment","label":"Change a comment","description":"Replaces the words of a comment. Only the person who wrote it can; the comment shows as edited. Returns the comment. Sends `comment.edited`.","arguments":[{"name":"p_comment_id","type":"uuid","required":true,"nullable":false},{"name":"p_body","type":"text","required":true,"nullable":false},{"name":"p_mentions","type":"text[]","required":false,"nullable":false}]}'),
  ('delete_comment', '{"operation":"delete_comment","rpc":"delete_comment","label":"Delete a comment","description":"Replaces a comment with \"This comment was deleted.\" so replies under it still read. The person who wrote it or a workspace administrator can. Sends `comment.deleted`.","arguments":[{"name":"p_comment_id","type":"uuid","required":true,"nullable":false}]}'),
  ('rename_workspace_group', '{"operation":"rename_workspace_group","rpc":"rename_workspace_group","label":"Rename a group","description":"Gives a group a new name; its members and the access it gives stay. Needs members access. Returns the group. Sends `workspace.group.renamed`.","arguments":[{"name":"p_group_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":true,"nullable":false}]}')
  ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
