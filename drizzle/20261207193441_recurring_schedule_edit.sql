-- A repeating booking or experiment can be changed after it is set up: its
-- title, how often it repeats, when it ends, its times and its notes. Until now
-- it could only be paused or ended, so changing a Tuesday slot to a Wednesday
-- one meant ending it and building it again.
--
-- `update_recurring_schedule` changes the pattern from now on. NULL keeps a
-- field. The repeat rule (frequency, interval, weekdays, offsets) is read as one
-- piece. `p_clear_end` replaces the end date and the count with the ones sent (none if omitted). A new start date is
-- not offered: what already happened stays as it was.
--
-- * Bookings still ahead are cancelled and made again to the new pattern, so a
--   slot that moved is not left behind. Past bookings and experiments are not
--   touched.
-- * Experiments already made stay. Days that were skipped or failed are tried
--   again under the new pattern.
--
-- Only the person who set a repeat up can change its pattern (they are the one
-- it books and creates as). Anyone who manages instruments can still pause or
-- end it. Sends `recurring.updated`.
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  IF position('''recurring_schedule''' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''recurring_schedule''::text]');
    EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
    EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
  END IF;
END $$;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES ('recurring.updated'), ('resource.updated')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES ('recurring.updated'), ('resource.updated')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

CREATE FUNCTION api.update_recurring_schedule(
    p_schedule_id uuid,
    p_title text DEFAULT NULL,
    p_frequency text DEFAULT NULL,
    p_interval_count integer DEFAULT NULL,
    p_weekdays smallint[] DEFAULT NULL,
    p_offsets_days integer[] DEFAULT NULL,
    p_ends_on date DEFAULT NULL,
    p_max_occurrences integer DEFAULT NULL,
    p_clear_end boolean DEFAULT false,
    p_start_time time DEFAULT NULL,
    p_end_time time DEFAULT NULL,
    p_lead_days integer DEFAULT NULL,
    p_notes text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  s api.recurring_schedules;
  v_frequency text;
  v_today date;
  v_booking uuid;
  v_cancelled int := 0;
  v_cancelled_ids uuid[] := '{}';
  v_result jsonb := jsonb_build_object('created', 0, 'skipped', 0, 'failed', 0, 'problems', '[]'::jsonb);
BEGIN
  SELECT * INTO s FROM api.recurring_schedules WHERE id = p_schedule_id AND workspace_id = v_ws FOR UPDATE;
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'repeating schedule not found in the active workspace' USING ERRCODE = 'SB022';
  END IF;
  IF s.created_by_user_id <> api.current_user_id() THEN
    RAISE EXCEPTION 'only the person who set up a repeat can change how it repeats' USING ERRCODE = '42501';
  END IF;
  IF s.status = 'ended' THEN
    RAISE EXCEPTION 'this repeat has ended' USING ERRCODE = 'SB024';
  END IF;
  IF p_title IS NOT NULL AND length(btrim(p_title)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'give the repeat a title' USING ERRCODE = '22023';
  END IF;
  IF p_frequency IS NOT NULL AND p_frequency NOT IN ('daily', 'weekly', 'monthly', 'offsets') THEN
    RAISE EXCEPTION 'a repeat is daily, weekly, monthly or on set days' USING ERRCODE = '22023';
  END IF;
  IF s.kind = 'experiment' AND (p_start_time IS NOT NULL OR p_end_time IS NOT NULL) THEN
    RAISE EXCEPTION 'an experiment repeat has no times' USING ERRCODE = '22023';
  END IF;
  IF p_ends_on IS NOT NULL AND p_ends_on < s.starts_on THEN
    RAISE EXCEPTION 'a repeat cannot end before it starts' USING ERRCODE = '22023';
  END IF;

  v_frequency := coalesce(p_frequency, s.frequency);
  v_today := (now() AT TIME ZONE s.timezone)::date;

  BEGIN
    UPDATE api.recurring_schedules
       SET title = coalesce(nullif(btrim(coalesce(p_title, '')), ''), title),
           frequency = v_frequency,
           interval_count = coalesce(p_interval_count, interval_count),
           weekdays = CASE WHEN v_frequency = 'weekly' THEN coalesce(p_weekdays, weekdays) ELSE NULL END,
           offsets_days = CASE WHEN v_frequency = 'offsets' THEN coalesce(p_offsets_days, offsets_days) ELSE NULL END,
           ends_on = CASE WHEN p_clear_end THEN p_ends_on ELSE coalesce(p_ends_on, ends_on) END,
           max_occurrences = CASE WHEN p_clear_end THEN p_max_occurrences ELSE coalesce(p_max_occurrences, max_occurrences) END,
           start_time = coalesce(p_start_time, start_time),
           end_time = coalesce(p_end_time, end_time),
           lead_days = coalesce(p_lead_days, lead_days),
           notes = CASE WHEN p_notes IS NULL THEN notes ELSE nullif(btrim(p_notes), '') END,
           updated_at = now()
     WHERE id = s.id
    RETURNING * INTO s;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'that is not a valid repeat: check the days, the interval and the end' USING ERRCODE = '22023';
  END;

  IF s.kind = 'booking' AND s.start_time IS NOT NULL AND s.end_time IS NOT NULL AND s.end_time <= s.start_time THEN
    RAISE EXCEPTION 'a booking must end after it starts' USING ERRCODE = '22023';
  END IF;

  IF s.kind = 'booking' THEN
    -- Bookings still ahead are made again to the new pattern.
    FOR v_booking IN
      SELECT b.id FROM api.recurring_occurrences o
        JOIN api.calendar_bookings b ON b.id = o.booking_id
       WHERE o.schedule_id = s.id AND o.occurrence_on >= v_today
         AND b.starts_at > now() AND b.status <> 'cancelled'
    LOOP
      PERFORM api.cancel_booking(v_booking);
      v_cancelled := v_cancelled + 1;
      v_cancelled_ids := v_cancelled_ids || v_booking;
    END LOOP;
    DELETE FROM api.recurring_occurrences
     WHERE schedule_id = s.id AND occurrence_on >= v_today
       AND (outcome <> 'created' OR booking_id = ANY (v_cancelled_ids));
  ELSE
    DELETE FROM api.recurring_occurrences
     WHERE schedule_id = s.id AND occurrence_on >= v_today AND outcome <> 'created';
  END IF;

  IF s.status = 'active' THEN
    v_result := api.materialise_recurring_schedule(s.id);
  END IF;

  PERFORM internal.emit_change_event(s.workspace_id, 'recurring_schedule', s.id, 'update', NULL, s.project_id,
    jsonb_build_object('kind', s.kind, 'title', s.title, 'frequency', s.frequency, 'status', s.status,
                       'cancelled', v_cancelled));

  RETURN jsonb_build_object('schedule', to_jsonb(s), 'result', v_result, 'cancelled', v_cancelled);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_recurring_schedule(uuid, text, text, integer, smallint[], integer[], date, integer, boolean, time, time, integer, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_recurring_schedule(uuid, text, text, integer, smallint[], integer[], date, integer, boolean, time, time, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_recurring_schedule(uuid, text, text, integer, smallint[], integer[], date, integer, boolean, time, time, integer, text) TO authenticated;

--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_instrument', '{"operation":"update_instrument","rpc":"update_instrument","label":"Edit an instrument’s details","description":"Omit a field to keep it; send an empty string to clear the make, model, serial number, place or owner. The name cannot be empty and a serial number must be unique in the workspace. Needs permission to manage instruments. Returns the instrument. Sends `instrument.updated`.","arguments":[{"name":"p_instrument_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":false,"nullable":true},{"name":"p_instrument_type","type":"text","required":false,"nullable":true},{"name":"p_vendor","type":"text","required":false,"nullable":true},{"name":"p_model","type":"text","required":false,"nullable":true},{"name":"p_serial_number","type":"text","required":false,"nullable":true},{"name":"p_location","type":"text","required":false,"nullable":true},{"name":"p_owner_id","type":"text","required":false,"nullable":true}]}'::jsonb),
  ('update_calendar_resource', '{"operation":"update_calendar_resource","rpc":"update_calendar_resource","label":"Edit a room, hood or bench","description":"Changes a bookable item that is not an instrument, such as a room, a hood or a bench. Omit a field to keep it; an empty `p_location` clears it. Instruments are edited with `update_instrument`. Needs a workspace writer. Returns the item. Sends `resource.updated`.","arguments":[{"name":"p_resource_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":false,"nullable":true},{"name":"p_code","type":"text","required":false,"nullable":true},{"name":"p_resource_type","type":"text","required":false,"nullable":true},{"name":"p_location","type":"text","required":false,"nullable":true},{"name":"p_capacity","type":"integer","required":false,"nullable":true},{"name":"p_timezone","type":"text","required":false,"nullable":true}]}'::jsonb),
  ('set_calendar_resource_archived', '{"operation":"set_calendar_resource_archived","rpc":"set_calendar_resource_archived","label":"Archive a room, hood or bench","description":"An archived item cannot be booked and drops out of the pickers; its past bookings stay. Instruments are retired with `set_instrument_retired`. Needs a workspace writer. Returns the item. Sends `resource.updated`.","arguments":[{"name":"p_resource_id","type":"uuid","required":true,"nullable":false},{"name":"p_archived","type":"boolean","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
