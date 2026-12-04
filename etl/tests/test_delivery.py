from datetime import date, datetime, timezone

from vale_verde_etl.delivery import (
    evaluate_redeliveries,
    is_old_pending,
    open_orders,
    truck_capacity_kg,
)

TODAY = date(2026, 11, 19)


def test_open_orders_skip_invoiced_deleted_departed_and_too_old():
    rows = [
        {"order_id": "PV-1", "store_id": "s1", "ordered_on": "2026-11-18", "kg": 120},
        {"order_id": "PV-2", "store_id": "s1", "ordered_on": "2026-11-18", "invoice_authorized": True},
        {"order_id": "PV-3", "store_id": "s2", "ordered_on": "2026-11-17", "deleted": True},
        {"order_id": "PV-4", "store_id": "s2", "ordered_on": "2026-11-17", "load_status": "departed"},
        {"order_id": "PV-5", "store_id": "s3", "ordered_on": "2026-08-01"},
        {"order_id": "PV-6", "store_id": "s3", "ordered_on": "2026-11-02", "departure_on": "2026-11-20", "kg": 80},
    ]
    orders = open_orders(rows, TODAY)
    assert [o.order_id for o in orders] == ["PV-1", "PV-6"]
    assert orders[1].reference_date == date(2026, 11, 20)


def test_old_pending_uses_departure_then_order_date():
    rows = [
        {"order_id": "PV-7", "store_id": "s1", "ordered_on": "2026-11-11"},
        {"order_id": "PV-8", "store_id": "s1", "ordered_on": "2026-11-01", "departure_on": "2026-11-20"},
    ]
    old, fresh = open_orders(rows, TODAY)
    assert is_old_pending(old, TODAY)
    assert not is_old_pending(fresh, TODAY)


def test_capacity_prefers_manager_value_then_history():
    assert truck_capacity_kg([3100, 4420, 2900]) == 4500
    assert truck_capacity_kg([3100], manager_override=9000) == 9000
    assert truck_capacity_kg([]) is None


def test_redelivery_brings_an_invoiced_order_even_when_old():
    rows = [
        {"order_id": "48301", "store_id": "s1", "ordered_on": "2026-08-01", "invoice_authorized": True, "kg": 90},
        {"order_id": "48302", "store_id": "s1", "ordered_on": "2026-11-18", "invoice_authorized": True},
        {"order_id": "48303", "store_id": "s1", "ordered_on": "2026-11-18", "invoice_authorized": True, "deleted": True},
    ]
    assert open_orders(rows, TODAY) == []
    brought = open_orders(rows, TODAY, redeliveries=["48301", "48302", "48303"])
    assert [o.order_id for o in brought] == ["48301", "48302"]
    assert all(o.redelivery for o in brought)


def _row(**extra):
    base = {
        "id": 1,
        "order_id": "48301",
        "created_at": "2026-11-19T09:00:00+00:00",
        "expires_at": "2026-11-26T09:00:00+00:00",
        "initial_load": None,
    }
    return {**base, **extra}


NOW = datetime(2026, 11, 19, 12, 0, tzinfo=timezone.utc)


def test_redelivery_first_sighting_keeps_the_load_it_came_back_from():
    keep, changes = evaluate_redeliveries([_row()], {"48301": {"load_id": 7120, "load_departed_on": "2026-11-19"}}, TODAY, NOW)
    assert keep == {"48301"}
    assert changes[0][1]["initial_load"] == 7120 and changes[0][1]["status"] == "active"


def test_redelivery_ends_only_on_a_new_load_that_already_left():
    row = _row(initial_load=7120)
    same, _ = evaluate_redeliveries([row], {"48301": {"load_id": 7120, "load_departed_on": "2026-11-19"}}, TODAY, NOW)
    assert same == {"48301"}
    tomorrow = date(2026, 11, 20)
    keep, changes = evaluate_redeliveries([row], {"48301": {"load_id": 7133, "load_departed_on": "2026-11-19"}}, tomorrow, NOW)
    assert keep == set()
    assert changes[0][1]["end_reason"] == "left on load 7133"
    # a new load that has not left yet (or leaves today) keeps it on the list
    later, _ = evaluate_redeliveries([row], {"48301": {"load_id": 7133, "load_departed_on": "2026-11-20"}}, tomorrow, NOW)
    assert later == {"48301"}


def test_redelivery_expires_after_seven_days_and_flags_unknown_orders():
    row = _row(initial_load=7120, expires_at="2026-11-19T11:00:00+00:00")
    keep, changes = evaluate_redeliveries([row], {"48301": {"load_id": 7120}}, TODAY, NOW)
    assert keep == set() and changes[0][1]["end_reason"] == "expired"
    keep, changes = evaluate_redeliveries([_row(order_id="99999")], {}, TODAY, NOW)
    assert keep == set() and changes[0][1]["status"] == "not_found"
