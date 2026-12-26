-- A pipeline's usual dataset and its kind of table are this lab's own ids: another
-- lab has neither, so the setup file leaves them out and the importer picks.
CREATE OR REPLACE FUNCTION internal.lab_setup_section(p_workspace_id uuid, p_section text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_items jsonb;
BEGIN
  IF p_section = 'sheetLayouts' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', d.key, 'name', d.name, 'description', d.description,
             'configuration', v.configuration)) ORDER BY d.key), '[]'::jsonb)
      INTO v_items
      FROM api.sheet_definitions d
      JOIN LATERAL (SELECT sv.configuration FROM api.sheet_definition_versions sv
                     WHERE sv.definition_id = d.id AND sv.lifecycle = 'published'
                     ORDER BY sv.version DESC LIMIT 1) v ON true
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active';

  ELSIF p_section = 'termLists' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', l.key, 'label', l.label, 'description', l.description,
             'terms', (SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                         'key', t.key, 'label', t.label, 'description', t.description,
                         'ontology', CASE WHEN t.ontology IS NULL THEN NULL
                           ELSE internal.lab_setup_drop_nulls(jsonb_build_object(
                             'source', t.ontology, 'id', t.short_form, 'uri', t.iri, 'label', t.ontology_label)) END))
                         ORDER BY t.display_order, t.key), '[]'::jsonb)
                         FROM api.term_list_terms t WHERE t.term_list_id = l.id AND t.lifecycle = 'active')))
             ORDER BY l.key), '[]'::jsonb)
      INTO v_items
      FROM api.term_lists l
     WHERE l.workspace_id = p_workspace_id AND l.lifecycle = 'active';

  ELSIF p_section = 'recordTypes' THEN
    WITH RECURSIVE tree AS (
      SELECT m.*, 0 AS depth FROM api.record_models m
       WHERE m.workspace_id = p_workspace_id
         AND (m.parent_key IS NULL OR NOT EXISTS (SELECT 1 FROM api.record_models pm
                                                   WHERE pm.workspace_id = m.workspace_id AND pm.key = m.parent_key))
      UNION ALL
      SELECT c.*, t.depth + 1 FROM api.record_models c
        JOIN tree t ON t.workspace_id = c.workspace_id AND t.key = c.parent_key
    ), published AS (
      SELECT t.*, v.definition
        FROM tree t
        JOIN LATERAL (SELECT mv.definition FROM api.record_model_versions mv
                       WHERE mv.model_id = t.id AND mv.lifecycle = 'published'
                       ORDER BY mv.version DESC LIMIT 1) v ON true
    ), custom AS (
      SELECT p.depth, p.key,
             internal.lab_setup_drop_nulls(jsonb_build_object(
               'key', p.key, 'name', p.name, 'prefix', p.identifier_prefix,
               'description', p.description, 'parent', p.parent_key,
               'registry', CASE WHEN p.is_registry THEN internal.lab_setup_drop_nulls(jsonb_build_object(
                  'keyFields', to_jsonb(p.registry_key_fields),
                  'sequenceField', p.registry_sequence_field,
                  'lotKind', p.registry_lot_kind)) ELSE NULL END,
               'fields', (SELECT coalesce(jsonb_agg(internal.lab_setup_field(f)
                                  ORDER BY coalesce((f->>'display_order')::integer, 0), f->>'field_name'), '[]'::jsonb)
                            FROM jsonb_array_elements(p.definition->'fields') f
                           WHERE coalesce(f->>'lifecycle', 'active') = 'active'),
               'rules', (SELECT jsonb_agg(jsonb_build_object('name', r.name, 'fields', to_jsonb(r.field_keys),
                                  'condition', r.condition, 'effect', r.effect, 'message', r.message) ORDER BY r.name)
                           FROM api.model_rules r WHERE r.workspace_id = p_workspace_id AND r.model_key = p.key),
               'links', (SELECT jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                                  'type', l.link_type, 'target', l.target_model_key,
                                  'min', l.min_links, 'max', l.max_links, 'label', l.label))
                                  ORDER BY l.link_type, l.target_model_key)
                           FROM api.model_relationship_rules l WHERE l.workspace_id = p_workspace_id AND l.source_model_key = p.key)
             )) AS item
        FROM published p
    ), builtin AS (
      SELECT 0 AS depth, d.kind AS key,
             jsonb_build_object('key', d.kind, 'builtIn', true,
               'fields', jsonb_agg(internal.lab_setup_field(to_jsonb(d) || jsonb_build_object('options',
                    coalesce((SELECT jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label,
                                       'displayOrder', o.display_order, 'lifecycle', o.lifecycle))
                                FROM api.model_field_options o WHERE o.definition_id = d.id), '[]'::jsonb)))
                    ORDER BY d.display_order, d.field_name)) AS item
        FROM api.record_field_definitions d
       WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active'
         AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = d.workspace_id AND m.key = d.kind)
       GROUP BY d.kind
    )
    SELECT coalesce(jsonb_agg(u.item ORDER BY u.depth, u.key), '[]'::jsonb) INTO v_items
      FROM (SELECT * FROM custom UNION ALL SELECT * FROM builtin) u;

  ELSIF p_section = 'workflows' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', coalesce(w.kind, '_default'),
             'statuses', (SELECT jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                            'key', s.key, 'label', s.label, 'category', s.category,
                            'initial', s.is_initial, 'setBy', s.set_by)) ORDER BY s.position)
                            FROM api.record_workflow_statuses s WHERE s.workflow_id = w.id),
             'needsReview', w.needs_review, 'needsSignature', w.needs_signature,
             'reasonWhenBackwards', w.reason_when_backwards,
             'requiredFields', to_jsonb(w.required_fields), 'movedBy', w.moved_by))
             ORDER BY coalesce(w.kind, '')), '[]'::jsonb)
      INTO v_items
      FROM api.record_workflows w
     WHERE w.workspace_id = p_workspace_id;

  ELSIF p_section = 'templates' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', t.key, 'name', t.name, 'description', t.description,
             'configuration', CASE WHEN jsonb_typeof(v.configuration->'placements') = 'array' THEN
               jsonb_set(v.configuration, '{placements}', (
                 SELECT coalesce(jsonb_agg(
                   CASE WHEN p ? 'definitionVersionId' THEN
                     (p - 'definitionVersionId') || jsonb_build_object('layout', (
                        SELECT sd.key FROM api.sheet_definition_versions sv
                          JOIN api.sheet_definitions sd ON sd.id = sv.definition_id
                         WHERE sv.id = (p->>'definitionVersionId')::uuid))
                   ELSE p END ORDER BY ord), '[]'::jsonb)
                   FROM jsonb_array_elements(v.configuration->'placements') WITH ORDINALITY AS pl(p, ord)))
               ELSE v.configuration END)) ORDER BY t.key), '[]'::jsonb)
      INTO v_items
      FROM api.notebook_templates t
      JOIN LATERAL (SELECT tv.configuration FROM api.notebook_template_versions tv
                     WHERE tv.template_id = t.id AND tv.lifecycle = 'published'
                     ORDER BY tv.version DESC LIMIT 1) v ON true
     WHERE t.workspace_id = p_workspace_id AND t.lifecycle = 'active';

  ELSIF p_section = 'pipelines' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', d.key, 'name', d.name, 'description', d.description,
             'configuration', CASE WHEN jsonb_typeof(v.configuration->'steps') = 'array' THEN
               -- People, subscriptions and datasets of this lab stay behind.
               jsonb_set(jsonb_set(v.configuration, '{inputs}', (
                 SELECT coalesce(jsonb_agg(i - 'datasetId' - 'schemaId' ORDER BY ord), '[]'::jsonb)
                   FROM jsonb_array_elements(coalesce(v.configuration->'inputs', '[]'::jsonb)) WITH ORDINALITY AS it(i, ord))), '{steps}', (
                 SELECT coalesce(jsonb_agg((s #- '{ask,askedUserIds}') #- '{notify,subscriptionId}' ORDER BY ord), '[]'::jsonb)
                   FROM jsonb_array_elements(v.configuration->'steps') WITH ORDINALITY AS st(s, ord)))
               ELSE v.configuration END)) ORDER BY d.key), '[]'::jsonb)
      INTO v_items
      FROM api.pipeline_definitions d
      JOIN LATERAL (SELECT pv.configuration FROM api.pipeline_definition_versions pv
                     WHERE pv.definition_id = d.id AND pv.lifecycle IN ('published', 'draft')
                     ORDER BY pv.version DESC LIMIT 1) v ON true
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active';

  ELSE
    RAISE EXCEPTION 'unknown setup section %', p_section USING ERRCODE = 'SB071';
  END IF;

  RETURN v_items;
END $function$;
