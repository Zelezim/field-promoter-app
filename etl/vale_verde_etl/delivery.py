"""Open orders and truck capacity for the delivery planner (fictional ERP shape).

Rules mirror the nightly job: an order is "open" when it has no authorized invoice,
is not deleted, is not on a load that already left, and was placed in the last
``lookback_days``. Truck capacity comes from a manager override when present,
otherwise from the heaviest load the truck has carried (rounded up to 100 kg).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Iterable, Mapping


@dataclass(frozen=True)
class OpenOrder:
    order_id: str
    store_id: str
    ordered_on: date
    departure_on: date | None
    kg: float

    @property
    def reference_date(self) -> date:
        return self.departure_on or self.ordered_on


def _as_date(value: object) -> date | None:
    if value in (None, ""):
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def open_orders(rows: Iterable[Mapping], today: date, lookback_days: int = 60) -> list[OpenOrder]:
    """Keep orders still waiting for delivery inside the lookback window."""
    oldest = today - timedelta(days=lookback_days)
    out: list[OpenOrder] = []
    for row in rows:
        if row.get("deleted") or row.get("invoice_authorized"):
            continue
        if row.get("load_status") == "departed":
            continue
        ordered_on = _as_date(row["ordered_on"])
        if ordered_on is None or ordered_on < oldest:
            continue
        out.append(
            OpenOrder(
                order_id=str(row["order_id"]),
                store_id=str(row["store_id"]),
                ordered_on=ordered_on,
                departure_on=_as_date(row.get("departure_on")),
                kg=float(row.get("kg") or 0),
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
