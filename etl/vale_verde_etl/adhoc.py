"""Ad-hoc visits: a promoter adds a store from their own portfolio to today's agenda.

The nightly job rebuilds the planned stops, but it must never cancel what a promoter added by
hand. The same rule keeps a store from appearing twice on the same day.
"""

from __future__ import annotations

POSITIONS = ("first", "after", "last")


def merge_agenda(planned: list[dict], existing: list[dict]) -> list[dict]:
    """Planned stops from the rebuild plus the ad-hoc stops already saved for those days."""
    keys = {(stop["visit_date"], stop["store_id"]) for stop in planned}
    kept = [
        stop
        for stop in existing
        if stop.get("adhoc") and (stop["visit_date"], stop["store_id"]) not in keys
    ]
    return planned + kept


def order_agenda(items: list[dict]) -> list[dict]:
    """Route stops by score (then order); ad-hoc stops where the promoter asked."""
    route = sorted((i for i in items if not i.get("adhoc")), key=lambda i: (-i["score"], i["order"]))
    adhoc = sorted((i for i in items if i.get("adhoc")), key=lambda i: (i["order"], i["id"]))
    result = [i for i in reversed([a for a in adhoc if a.get("position") == "first"])] + route
    for item in (a for a in adhoc if a.get("position") == "after"):
        index = next((n for n, other in enumerate(result) if other["id"] == item.get("after_id")), -1)
        if index < 0:
            result.append(item)
        else:
            result.insert(index + 1, item)
    result += [a for a in adhoc if a.get("position") not in ("first", "after")]
    return result
