"""Which SKUs were invoiced to a store recently. The stock-out picker only offers these."""

from __future__ import annotations

from datetime import date, timedelta


def invoiced_skus(lines: list[dict], store_id: str, today: date, days: int = 90) -> list[dict]:
    """[{sku, last_sale, invoices}] for the store, newest sale first. One row per SKU."""
    start = today - timedelta(days=max(days, 1))
    by_sku: dict[str, dict] = {}
    for line in lines:
        if line["store_id"] != store_id:
            continue
        issued = date.fromisoformat(line["issued_on"])
        if issued < start or issued > today:
            continue
        row = by_sku.setdefault(line["sku"], {"sku": line["sku"], "last_sale": issued, "invoices": set()})
        row["last_sale"] = max(row["last_sale"], issued)
        row["invoices"].add(line["invoice_id"])
    rows = [
        {"sku": r["sku"], "last_sale": r["last_sale"].isoformat(), "invoices": len(r["invoices"])}
        for r in by_sku.values()
    ]
    rows.sort(key=lambda r: r["sku"])
    rows.sort(key=lambda r: r["last_sale"], reverse=True)
    return rows
