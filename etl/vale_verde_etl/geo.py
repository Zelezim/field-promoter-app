"""Check-in distance rules, shared in spirit with shared/geo.js.

A point counts as "far" only when it is beyond the allowed distance plus the GPS accuracy
the phone reported (the accuracy slack is capped, so a bad signal never excuses a long walk).
"""

from __future__ import annotations

import math

CHECKIN_LIMIT_M = 150
ACCURACY_SLACK_MAX_M = 100


def distance_m(a: dict | None, b: dict | None) -> int | None:
    if not a or not b or a.get("lat") is None or b.get("lat") is None:
        return None
    radius = 6371000
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    d_lat = p2 - p1
    d_lng = math.radians(b["lng"] - a["lng"])
    h = math.sin(d_lat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(d_lng / 2) ** 2
    return round(2 * radius * math.asin(min(1.0, math.sqrt(h))))


def assess_point(point: dict | None, store: dict | None, limit: int = CHECKIN_LIMIT_M) -> dict:
    """state is one of no_gps, no_store, near, far."""
    if not point or point.get("lat") is None or point.get("lng") is None:
        return {"state": "no_gps", "meters": None, "tolerance": None}
    accuracy = max(0.0, float(point.get("accuracyM") or 0))
    if not store or store.get("lat") is None or store.get("lng") is None:
        return {"state": "no_store", "meters": None, "tolerance": None}
    meters = distance_m(point, store)
    tolerance = limit + min(accuracy, ACCURACY_SLACK_MAX_M)
    return {"state": "far" if meters > tolerance else "near", "meters": meters, "tolerance": tolerance}


def flag_far_visits(visits: list[dict], stores_by_id: dict[str, dict]) -> list[dict]:
    """Visits whose check-in or check-out landed far from the registered store."""
    flagged = []
    for visit in visits:
        store = stores_by_id.get(visit["storeId"])
        arrival = assess_point(visit.get("checkin"), store)
        departure = assess_point(visit.get("checkout"), store) if visit.get("checkout") else None
        if arrival["state"] == "far" or (departure and departure["state"] == "far"):
            flagged.append({"visitId": visit["id"], "arrival": arrival, "departure": departure})
    return flagged
