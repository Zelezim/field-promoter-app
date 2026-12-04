/** Freshness of the nightly ERP load, for the banner on the manager desk. */

export const STALE_AFTER_HOURS = 26;

/** "19/11 04:42", from an ISO timestamp, read in the demo clock (no time zone shift). */
export function stamp(iso) {
  const text = String(iso ?? "");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return "";
  return `${text.slice(8, 10)}/${text.slice(5, 7)} ${text.slice(11, 16)}`;
}

/**
 * @param {Array<{ startedAt: string, finishedAt?: string|null, status: "ok"|"failed"|"running", message?: string }> | null} runs
 * @returns {{ level: "ok"|"stale"|"failed"|"never"|"demo", at: string, hours?: number, message: string|null }}
 */
export function loadStatus(runs, now = new Date()) {
  if (runs == null) return { level: "demo", at: "", message: null };
  const ok = runs.filter((r) => r.status === "ok" && r.finishedAt).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0] ?? null;
  const last = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  const failedAfter = Boolean(last && last.status === "failed" && (!ok || last.startedAt > ok.finishedAt));
  const message = failedAfter ? `${stamp(last.startedAt)}${last.message ? `: ${String(last.message).slice(0, 160)}` : ""}` : null;
  if (!ok) return { level: failedAfter ? "failed" : "never", at: "", message };
  const hours = (now.getTime() - new Date(ok.finishedAt).getTime()) / 3_600_000;
  if (hours > STALE_AFTER_HOURS) return { level: "stale", at: stamp(ok.finishedAt), hours: Math.floor(hours), message };
  return { level: failedAfter ? "failed" : "ok", at: stamp(ok.finishedAt), message };
}
