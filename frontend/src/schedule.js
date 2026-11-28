// Visit schedule: visit day, due today, overdue, next visit (Phase 1).
// HBNC days: 1, 3, 7, 14, 21, 28, 42. Institutional C-section: starts at day 7 (see template.visit_days_c_section).
export const VISIT_DAYS = [1, 3, 7, 14, 21, 28, 42];

/** Age in days, where the day of delivery is day 1. */
export function babyDay(deliveryDateIso, today = new Date()) {
  const d = new Date(deliveryDateIso + "T00:00:00");
  const t = new Date(today.toISOString().slice(0, 10) + "T00:00:00");
  return Math.round((t - d) / 86400000) + 1;
}
