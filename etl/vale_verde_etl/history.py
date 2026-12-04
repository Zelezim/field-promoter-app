"""Completed visits implied by the fixed route, before the demo clock."""

from __future__ import annotations

import hashlib
import math
from datetime import timedelta

from vale_verde_etl.agenda import parse_iso, route_runs_on


def _roll(key: str, salt: str) -> float:
    """Deterministic number in [0, 1) so the fixture never changes between runs."""
    digest = hashlib.sha256(f"{key}|{salt}".encode()).digest()
    return int.from_bytes(digest[:4], "big") / 2**32


def offset_point(lat: float, lng: float, north_m: float, east_m: float) -> dict:
    return {
        "lat": round(lat + north_m / 111320, 6),
        "lng": round(lng + east_m / (111320 * math.cos(math.radians(lat))), 6),
    }


def _clock(day: str, minutes: int) -> str:
    return f"{day}T{minutes // 60:02d}:{minutes % 60:02d}:00Z"


def timed_visit(stop_id: str, day: str, shift: str, order: int, store: dict) -> dict:
    """Arrival, departure and GPS points for a completed visit. Mostly near the store; a few are not."""
    start = (8 * 60 + 10 if shift == "morning" else 13 * 60 + 20) + (order - 1) * 55
    start += int(_roll(stop_id, "start") * 12)
    minutes = 14 + int(_roll(stop_id, "minutes") * 24)
    far = _roll(stop_id, "far") < 0.09
    no_gps = _roll(stop_id, "nogps") < 0.05
    angle = _roll(stop_id, "angle") * math.tau
    meters = 320 + _roll(stop_id, "meters") * 520 if far else 15 + _roll(stop_id, "meters") * 85
    accuracy = round(6 + _roll(stop_id, "accuracy") * 30)
    arrival = offset_point(store["lat"], store["lng"], meters * math.cos(angle), meters * math.sin(angle))
    leaving = offset_point(
        store["lat"], store["lng"], (meters * 0.6) * math.cos(angle + 1), (meters * 0.6) * math.sin(angle + 1)
    )
    return {
        "checkinAt": _clock(day, start),
        "checkoutAt": _clock(day, start + minutes),
        "durationMin": minutes,
        "noGps": no_gps,
        "checkin": None if no_gps else {**arrival, "accuracyM": accuracy},
        "checkout": None if no_gps else {**leaving, "accuracyM": accuracy + 4},
    }


def build_visits(fixture: dict, lookback_days: int = 28) -> list[dict]:
    demo_today = fixture["demoToday"]
    start = parse_iso(demo_today) - timedelta(days=lookback_days)
    missed_stores = set(fixture.get("missedStoresBeforeToday", []))
    missed_ids = set(fixture.get("missedStopIds", []))
    promoters = [person["id"] for person in fixture["people"] if person["role"] == "promoter"]
    stores = {store["id"]: store for store in fixture["stores"]}
    visits = []
    cursor = start
    last = parse_iso(demo_today)
    while cursor < last:
        iso = cursor.isoformat()
        for promoter_id in promoters:
            for route in fixture["routes"]:
                if route["promoterId"] != promoter_id:
                    continue
                if not route_runs_on(route, iso):
                    continue
                stop_id = f"{iso}:{promoter_id}:{route['storeId']}"
                if route["storeId"] in missed_stores or stop_id in missed_ids:
                    continue
                visits.append(
                    {
                        "id": f"vis_{stop_id}",
                        "stopId": stop_id,
                        "storeId": route["storeId"],
                        "promoterId": promoter_id,
                        "date": iso,
                        "status": "completed",
                        **timed_visit(stop_id, iso, route["shift"], route["order"], stores[route["storeId"]]),
                    }
                )
        cursor += timedelta(days=1)
    return visits
