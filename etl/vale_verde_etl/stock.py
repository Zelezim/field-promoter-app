"""Stock in pieces for by-weight products, stored in kilograms.

The promoter counts wheels or bars; the warehouse keeps kilograms. The factor is the catalog net
weight per piece. Without a factor the promoter keeps typing kilograms.
"""

from __future__ import annotations


def piece_factor_kg(unit: str | None, net_weight_kg: float | None) -> float | None:
    if str(unit or "").strip().upper() != "KG":
        return None
    if net_weight_kg is None or net_weight_kg <= 0:
        return None
    return float(net_weight_kg)


def pieces_to_kg(pieces: float, factor: float) -> float | None:
    if pieces is None or pieces < 0:
        return None
    return round(pieces * factor, 2)


def divergent_price(price: float | None, reference: float | None, tolerance: float = 0.1) -> str | None:
    """Suggest the shelf-price tag against a reference price: too_high, too_low or None."""
    if price is None or reference is None or reference <= 0:
        return None
    if price >= reference * (1 + tolerance):
        return "too_high"
    if price <= reference * (1 - tolerance):
        return "too_low"
    return None
