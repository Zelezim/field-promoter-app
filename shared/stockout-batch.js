/** Stock-out batch: tick several products, give each its reason, register them together. */

/** What is missing before the batch can be registered. Empty list = ready. */
export function batchIssues(batch) {
  if (!batch.length) return ["empty"];
  const missing = batch.filter((item) => !item.reason).length;
  return missing ? [`reason:${missing}`] : [];
}

/** Add a product to the batch, once. */
export function addToBatch(batch, item) {
  return batch.some((current) => current.sku === item.sku) ? batch : [...batch, { reason: "", ...item }];
}

/**
 * Merge the batch into the visit draft. A product with a count keeps its quantity and gains the
 * stock-out and reason; a product without one enters with zero on hand.
 */
export function applyBatch(draft, batch) {
  const counts = draft.counts.map((row) => ({ ...row }));
  let stockouts = draft.stockouts.map((row) => ({ ...row }));
  for (const item of batch) {
    if (!counts.some((row) => row.sku === item.sku)) counts.push({ sku: item.sku, onHand: 0, facings: 0 });
    const existing = stockouts.find((row) => row.sku === item.sku);
    if (existing) {
      existing.reason = item.reason;
      if (item.noteId) existing.noteId = item.noteId;
    } else {
      stockouts = [...stockouts, { sku: item.sku, reason: item.reason, ...(item.noteId ? { noteId: item.noteId } : {}) }];
    }
  }
  return { ...draft, counts, stockouts };
}
