"""Rules added with the field and manager features: geo, ad-hoc visits, invoiced SKUs, kg stock, price, run log."""

import sqlite3
from datetime import date, datetime, timezone

from vale_verde_etl.adhoc import merge_agenda, order_agenda
from vale_verde_etl.geo import ACCURACY_SLACK_MAX_M, assess_point, distance_m, flag_far_visits
from vale_verde_etl.history import offset_point, timed_visit
from vale_verde_etl.invoiced import invoiced_skus
from vale_verde_etl.runs import finish_run, freshness, hours_ago, start_run
from vale_verde_etl.stock import divergent_price, piece_factor_kg, pieces_to_kg

STORE = {"lat": -21.25, "lng": -44.9}


def test_distance_and_far_rule_with_capped_accuracy():
    near = {**offset_point(STORE["lat"], STORE["lng"], 100, 0), "accuracyM": 5}
    assert abs(distance_m(near, STORE) - 100) <= 2
    assert assess_point(near, STORE)["state"] == "near"
    far = {**offset_point(STORE["lat"], STORE["lng"], 400, 0), "accuracyM": 5}
    assert assess_point(far, STORE)["state"] == "far"
    # a weak signal excuses up to the cap, never more
    weak = {**offset_point(STORE["lat"], STORE["lng"], 240, 0), "accuracyM": 90}
    assert assess_point(weak, STORE)["state"] == "near"
    very_weak = {**offset_point(STORE["lat"], STORE["lng"], 400, 0), "accuracyM": 5000}
    assert assess_point(very_weak, STORE)["tolerance"] == 150 + ACCURACY_SLACK_MAX_M
    assert assess_point(very_weak, STORE)["state"] == "far"
    assert assess_point(None, STORE)["state"] == "no_gps"
    assert assess_point(near, None)["state"] == "no_store"


def test_flag_far_visits_looks_at_arrival_and_departure():
    visits = [
        {"id": "a", "storeId": "s", "checkin": {**offset_point(-21.25, -44.9, 20, 0)}, "checkout": None},
        {"id": "b", "storeId": "s", "checkin": {**offset_point(-21.25, -44.9, 20, 0)}, "checkout": {**offset_point(-21.25, -44.9, 700, 0)}},
        {"id": "c", "storeId": "s", "checkin": None, "checkout": None},
    ]
    assert [row["visitId"] for row in flag_far_visits(visits, {"s": STORE})] == ["b"]


def test_timed_visit_is_deterministic_and_consistent():
    one = timed_visit("2026-11-10:p:s", "2026-11-10", "morning", 1, STORE)
    two = timed_visit("2026-11-10:p:s", "2026-11-10", "morning", 1, STORE)
    assert one == two
    assert one["checkoutAt"] > one["checkinAt"]
    assert 14 <= one["durationMin"] < 38
    assert (one["checkin"] is None) == one["noGps"]


def test_nightly_rebuild_never_cancels_an_adhoc_stop():
    planned = [{"visit_date": "2026-11-19", "store_id": "s1", "order": 1}]
    existing = [
        {"visit_date": "2026-11-19", "store_id": "s9", "adhoc": True},
        {"visit_date": "2026-11-19", "store_id": "s1", "adhoc": True},  # same store as a planned stop: not twice
        {"visit_date": "2026-11-19", "store_id": "s7"},  # an old planned stop is dropped
    ]
    merged = merge_agenda(planned, existing)
    assert [(s["store_id"], bool(s.get("adhoc"))) for s in merged] == [("s1", False), ("s9", True)]


def test_adhoc_goes_first_after_or_last():
    route = [{"id": f"r{i}", "score": 90 - i, "order": i} for i in range(3)]
    adhoc = [
        {"id": "a1", "adhoc": True, "position": "first", "order": 1, "score": 0},
        {"id": "a2", "adhoc": True, "position": "after", "after_id": "r1", "order": 2, "score": 0},
        {"id": "a3", "adhoc": True, "position": "last", "order": 3, "score": 0},
        {"id": "a4", "adhoc": True, "position": "after", "after_id": "gone", "order": 4, "score": 0},
    ]
    assert [i["id"] for i in order_agenda(route + adhoc)] == ["a1", "r0", "r1", "a2", "r2", "a4", "a3"]


def test_invoiced_skus_window_and_order():
    today = date(2026, 11, 19)
    lines = [
        {"store_id": "s", "sku": "B", "issued_on": "2026-11-10", "invoice_id": "1"},
        {"store_id": "s", "sku": "A", "issued_on": "2026-11-10", "invoice_id": "2"},
        {"store_id": "s", "sku": "A", "issued_on": "2026-11-12", "invoice_id": "3"},
        {"store_id": "s", "sku": "OLD", "issued_on": "2026-06-01", "invoice_id": "4"},
        {"store_id": "other", "sku": "Z", "issued_on": "2026-11-12", "invoice_id": "5"},
        {"store_id": "s", "sku": "FUTURE", "issued_on": "2026-11-30", "invoice_id": "6"},
    ]
    rows = invoiced_skus(lines, "s", today)
    assert [(r["sku"], r["last_sale"], r["invoices"]) for r in rows] == [("A", "2026-11-12", 2), ("B", "2026-11-10", 1)]
    assert invoiced_skus(lines, "nobody", today) == []


def test_kg_stock_uses_the_catalog_weight_per_piece():
    assert piece_factor_kg("KG", 3.0) == 3.0
    assert piece_factor_kg("kg", None) is None
    assert piece_factor_kg("UN", 3.0) is None
    assert pieces_to_kg(12, 3.0) == 36.0
    assert pieces_to_kg(2.5, 0.2) == 0.5
    assert pieces_to_kg(-1, 3.0) is None


def test_price_suggestion_band():
    assert divergent_price(12.0, 10.0) == "too_high"
    assert divergent_price(8.9, 10.0) == "too_low"
    assert divergent_price(10.5, 10.0) is None
    assert divergent_price(10.0, None) is None


def test_run_log_freshness():
    db = sqlite3.connect(":memory:")
    now = datetime(2026, 11, 19, 12, 0, tzinfo=timezone.utc)
    assert freshness(db, now)["level"] == "never"
    run = start_run(db, hours_ago(30, now))
    finish_run(db, run, ok=True, shipment_lines=400, finished_at=hours_ago(29.5, now))
    assert freshness(db, now)["level"] == "stale"
    run = start_run(db, hours_ago(2, now))
    finish_run(db, run, ok=True, shipment_lines=420, finished_at=hours_ago(1.8, now))
    assert freshness(db, now)["level"] == "ok"
    run = start_run(db, hours_ago(0.5, now))
    finish_run(db, run, ok=False, message="ERP unreachable", finished_at=hours_ago(0.4, now))
    assert freshness(db, now)["level"] == "failed"
