from datetime import date

from vale_verde_etl.delivery import is_old_pending, open_orders, truck_capacity_kg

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
