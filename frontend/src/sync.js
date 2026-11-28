// Sync: beneficiaries first, then visits + PDF with idempotency key; retry on online/open/button (Phase 5).
export async function syncNow() {
  throw new Error("Phase 5");
}
