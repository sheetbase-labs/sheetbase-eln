"""Calls whose arguments the database cannot do without: each has to work by name, as the contract says."""
from __future__ import annotations

from _helpers import first


def test_an_email_webhook_needs_no_url(client, workspace_id, user_id, unique):
    made = first(
        client.rpc.create_webhook_subscription(
            workspace_id=workspace_id, key=f"mail-{unique}", channel_type="email", recipient_user_id=user_id
        )
    )
    stored = client.tables.webhook_subscriptions.list(where={"key": f"mail-{unique}"})
    assert [row["channel_type"] for row in stored] == ["email"]
    assert stored[0]["url"] is None


def test_a_rate_and_a_price_without_a_currency(client, workspace_id, project_id, unique):
    instrument = first(client.instruments.create_instrument(workspace_id=workspace_id, name=f"Priced {unique}"))
    client.rpc.set_instrument_rate(instrument_id=instrument["id"], rate_per_hour=12.5, currency="GBP")
    assert float(client.tables.instrument_rates.list(where={"instrument_id": instrument["id"]})[0]["rate_per_hour"]) == 12.5

    material = client.records.create(
        project_id=project_id, kind="material", title=f"Costed {unique}", status="available",
        properties={"lot": f"L-{unique}", "quantity": 1, "unit": "mL", "expiry": "2027-06-30"},
    )
    order = first(client.materials.request_reagent_order(material_record_id=str(material.id), quantity=2))
    client.rpc.set_reagent_order_price(order_id=order["id"], total_price=40, currency="GBP")
    assert client.tables.reagent_order_prices.list(where={"order_id": order["id"]})


def test_a_project_status_report_for_all_projects(client, workspace_id):
    rows = client.rpc.report_project_status(
        workspace_id=workspace_id, project_id=None, from_="2026-01-01T00:00:00Z", to="2027-01-01T00:00:00Z"
    )
    assert isinstance(rows, list)


def test_a_scheduled_report_is_made(client, user_id, unique):
    made = first(
        client.rpc.save_scheduled_report(
            id=None, name=f"Weekly {unique}", kind="project_status", project_id=None, period="previous_week",
            open_hours=10, frequency="weekly", weekday=1, month_day=1, send_hour=8, time_zone="UTC",
            recipient_user_ids=[user_id],
        )
    )
    assert made["name"] == f"Weekly {unique}"


def test_an_access_rule_for_a_person(client, project_id, user_id):
    rule = first(
        client.rpc.set_project_access_rule(
            project_id=project_id, user_id=user_id, group_id=None, can_view=True, can_edit=True,
            can_review=True, client_portal=False, can_manage=True,
        )
    )
    assert rule["can_manage"] is True


def test_release_rules_and_storage_readings(client, workspace_id, unique):
    client.rpc.set_sample_release_rules(workspace_id=workspace_id, sample_type="lysate", rules=[])
    code = unique[:4].upper()
    site = first(client.storage.create_storage_location(workspace_id=workspace_id, level="site", name=f"Site {unique}", code=f"S{code}"))
    room = first(client.storage.create_storage_location(workspace_id=workspace_id, level="room", name=f"Room {unique}", code=f"R{code}", parent_location_id=site["id"]))
    client.rpc.record_storage_readings(
        unit_id=None, room_id=room["id"], readings=[{"feed": "temperature", "value": 21.5, "unit": "C"}]
    )


def test_a_publication_target_is_added(client, workspace_id, unique):
    made = first(
        client.rpc.save_publication_target(
            workspace_id=workspace_id, id=None, kind="zenodo", name=f"Zenodo {unique}", base_url="https://zenodo.org"
        )
    )
    assert made["name"] == f"Zenodo {unique}"
