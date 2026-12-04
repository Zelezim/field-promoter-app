"""Run log for the nightly job: one row per run, so the manager desk can say how fresh the data is."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone

RUNS_DDL = """
create table if not exists etl_run (
  id integer primary key autoincrement,
  started_at text not null,
  finished_at text,
  status text not null check (status in ('running', 'ok', 'failed')),
  shipment_lines integer,
  message text
)
"""

STALE_AFTER_HOURS = 26


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def start_run(db: sqlite3.Connection, started_at: str | None = None) -> int:
    db.execute(RUNS_DDL)
    cursor = db.execute(
        "insert into etl_run (started_at, status) values (?, 'running')", (started_at or _now(),)
    )
    db.commit()
    return int(cursor.lastrowid)


def finish_run(
    db: sqlite3.Connection,
    run_id: int,
    ok: bool,
    shipment_lines: int | None = None,
    message: str | None = None,
    finished_at: str | None = None,
) -> None:
    db.execute(
        "update etl_run set finished_at = ?, status = ?, shipment_lines = ?, message = ? where id = ?",
        (finished_at or _now(), "ok" if ok else "failed", shipment_lines, (message or "")[:300], run_id),
    )
    db.commit()


def freshness(db: sqlite3.Connection, now: datetime | None = None) -> dict:
    """level: ok, stale, failed, never. Mirrors shared/etl-status.js."""
    db.execute(RUNS_DDL)
    now = now or datetime.now(timezone.utc)
    last_ok = db.execute(
        "select finished_at from etl_run where status = 'ok' order by finished_at desc limit 1"
    ).fetchone()
    last = db.execute("select started_at, status, message from etl_run order by id desc limit 1").fetchone()
    failed_after = bool(last and last[1] == "failed" and (not last_ok or last[0] > last_ok[0]))
    if not last_ok:
        return {"level": "failed" if failed_after else "never", "last_ok": None}
    hours = (now - datetime.fromisoformat(last_ok[0])).total_seconds() / 3600
    if hours > STALE_AFTER_HOURS:
        return {"level": "stale", "last_ok": last_ok[0], "hours": int(hours)}
    return {"level": "failed" if failed_after else "ok", "last_ok": last_ok[0]}


def hours_ago(hours: float, now: datetime | None = None) -> str:
    return ((now or datetime.now(timezone.utc)) - timedelta(hours=hours)).isoformat(timespec="seconds")
