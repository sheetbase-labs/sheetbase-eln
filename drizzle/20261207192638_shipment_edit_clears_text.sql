-- Editing a shipment in the app can now clear a carrier, tracking reference or
-- note. `update_shipment` kept the old text for an empty string, so a field
-- could be changed but never emptied. Now NULL still means "keep", and an
-- empty string clears. The counterparty cannot be cleared.
CREATE OR REPLACE FUNCTION api.update_shipment(
    p_shipment_id uuid, p_counterparty text DEFAULT NULL, p_carrier text DEFAULT NULL,
    p_tracking_reference text DEFAULT NULL, p_expected_on date DEFAULT NULL, p_notes text DEFAULT NULL,
    p_items jsonb DEFAULT NULL)
RETURNS api.shipments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_shipment api.shipments;
BEGIN
  IF v_workspace_id IS NULL OR api.has_capability(v_workspace_id, 'work.samples') IS NOT TRUE THEN
    RAISE EXCEPTION 'not permitted: needs work.samples' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_shipment FROM api.shipments WHERE id = p_shipment_id AND workspace_id = v_workspace_id FOR UPDATE;
  IF v_shipment.id IS NULL THEN
    RAISE EXCEPTION 'shipment not found' USING ERRCODE = 'SB036';
  END IF;
  IF v_shipment.status NOT IN ('draft', 'in_transit') THEN
    RAISE EXCEPTION 'a % shipment can no longer be changed', v_shipment.status USING ERRCODE = '22023';
  END IF;
  IF p_items IS NOT NULL AND v_shipment.status <> 'draft' THEN
    RAISE EXCEPTION 'the manifest is fixed once the shipment has left' USING ERRCODE = '22023';
  END IF;
  IF p_counterparty IS NOT NULL AND btrim(p_counterparty) = '' THEN
    RAISE EXCEPTION 'say who it is going to or coming from' USING ERRCODE = '22023';
  END IF;
  UPDATE api.shipments
     SET counterparty = coalesce(nullif(btrim(coalesce(p_counterparty, '')), ''), counterparty),
         carrier = CASE WHEN p_carrier IS NULL THEN carrier ELSE nullif(btrim(p_carrier), '') END,
         tracking_reference = CASE WHEN p_tracking_reference IS NULL THEN tracking_reference ELSE nullif(btrim(p_tracking_reference), '') END,
         expected_on = coalesce(p_expected_on, expected_on),
         notes = CASE WHEN p_notes IS NULL THEN notes ELSE nullif(btrim(p_notes), '') END,
         updated_at = now()
   WHERE id = v_shipment.id
  RETURNING * INTO v_shipment;
  IF p_items IS NOT NULL THEN
    PERFORM internal.write_shipment_items(v_shipment, p_items);
  END IF;
  RETURN v_shipment;
END $$;
