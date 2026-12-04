"""Open orders and truck capacity for the delivery planner (fictional ERP shape).

Rules mirror the nightly job: an order is "open" when it has no authorized invoice,
is not deleted, is not on a load that already left, and was placed in the last
``lookback_days``. Truck capacity comes from a manager override when present,
otherwise from the heaviest load the truck has carried (rounded up to 100 kg).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Iterable, Mapping


@dataclass(frozen=True)
class OpenOrder:
    order_id: str
    store_id: str
    ordered_on: date
    departure_on: date | None
    kg: float
    redelivery: bool = False

    @property
    def reference_date(self) -> date:
        return self.departure_on or self.ordered_on


def _as_date(value: object) -> date | None:
    if value in (None, ""):
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def open_orders(
    rows: Iterable[Mapping],
    today: date,
    lookback_days: int = 60,
    redeliveries: Iterable[str] = (),
) -> list[OpenOrder]:
    """Keep orders still waiting for delivery inside the lookback window.

    ``redeliveries`` are order ids the manager typed in: they already left, were not delivered,
    came back and go out again. They skip the invoice, departed and age filters, but a deleted
    order never comes back.
    """
    oldest = today - timedelta(days=lookback_days)
    again = {str(order_id) for order_id in redeliveries}
    out: list[OpenOrder] = []
    for row in rows:
        if row.get("deleted"):
            continue
        redelivery = str(row["order_id"]) in again
        if not redelivery:
            if row.get("invoice_authorized") or row.get("load_status") == "departed":
                continue
        ordered_on = _as_date(row["ordered_on"])
        if ordered_on is None or (ordered_on < oldest and not redelivery):
            continue
        out.append(
            OpenOrder(
                order_id=str(row["order_id"]),
                store_id=str(row["store_id"]),
                ordered_on=ordered_on,
                departure_on=_as_date(row.get("departure_on")),
                kg=float(row.get("kg") or 0),
                redelivery=redelivery,
            )
        )
    return sorted(out, key=lambda o: (o.reference_date, o.order_id))


def is_old_pending(order: OpenOrder, today: date, days: int = 3) -> bool:
    return order.reference_date < today - timedelta(days=days)


def truck_capacity_kg(load_history_kg: Iterable[float], manager_override: float | None = None) -> int | None:
    """Manager value wins; else the heaviest past load rounded up to 100 kg."""
    if manager_override:
        return int(manager_override)
    loads = [kg for kg in load_history_kg if kg and kg > 0]
    if not loads:
        return None
    return int(math.ceil(max(loads) / 100.0) * 100)


REDELIVERY_DAYS = 7
NOT_FOUND = "order not found in the ERP (wrong number or deleted)"


def evaluate_redeliveries(
    active: list[Mapping],
    seen: Mapping[str, Mapping],
    today: date,
    now: datetime,
) -> tuple[set[str], list[tuple[object, dict]]]:
    """Decide each active re-delivery. Returns (order ids that stay on the list, [(row id, changes)]).

    A re-delivery ends when it expires (7 days), or when the order leaves again on a NEW load: a load
    different from the one it came back from (``initial_load``), that departed on or after the day the
    re-delivery was entered and before today. The load it came back from never ends it, even when that
    load left the same day the manager typed the number in. An order the ERP does not know is flagged.
    """
    keep: set[str] = set()
    changes: list[tuple[object, dict]] = []
    stamp = now.astimezone(timezone.utc).isoformat(timespec="seconds")
    for row in active:
        order_id = str(row["order_id"])
        found = seen.get(order_id)
        if found is None:
            changes.append((row["id"], {"status": "not_found", "message": NOT_FOUND, "checked_at": stamp}))
            continue
        if datetime.fromisoformat(str(row["expires_at"]).replace("Z", "+00:00")) <= now:
            changes.append((row["id"], {"status": "closed", "closed_at": stamp, "end_reason": "expired"}))
            continue
        update: dict = {}
        initial = row.get("initial_load")
        load = found.get("load_id")
        if initial is None:
            update["initial_load"] = int(load or 0)
            update["status"] = "active"
            keep.add(order_id)
            changes.append((row["id"], {**update, "checked_at": stamp}))
            continue
        departed_on = _as_date(found.get("load_departed_on"))
        entered_on = datetime.fromisoformat(str(row["created_at"]).replace("Z", "+00:00")).date()
        new_load = load is not None and int(load) != int(initial)
        if new_load and departed_on and entered_on <= departed_on < today:
            changes.append(
                (row["id"], {"status": "closed", "closed_at": stamp, "end_reason": f"left on load {load}"})
            )
            continue
        keep.add(order_id)
    return keep, changes
