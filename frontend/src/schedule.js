// HBNC visit schedule. Pure functions, no DOM; tested in frontend/tests/schedule.test.mjs.
//
// Guidelines 2014, book p.12: home delivery = days 1, 3, 7, 14, 21, 28, 42;
// institutional = days 3 ... 42; Caesarean section (mother home after 5-6 days) = days 7 ... 42.
// Day 1 = the day of birth.

export const ALL_DAYS = [1, 3, 7, 14, 21, 28, 42];
const LAST_ACTIONABLE_DAY = 48; // a missed day-42 visit stays "overdue" for one more week

/** Local calendar date as "YYYY-MM-DD". */
export function isoDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function toUtcDays(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

export function addDays(iso, n) {
  const d = new Date((toUtcDays(iso) + n) * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Baby's day of life; the day of birth is day 1. */
export function babyDay(deliveryDate, today = isoDate()) {
  return toUtcDays(today) - toUtcDays(deliveryDate) + 1;
}

/** Calendar date of a given visit day. */
export function dateForDay(deliveryDate, day) {
  return addDays(deliveryDate, day - 1);
}

/** Scheduled visit days for this mother/baby. */
export function scheduledDays(b) {
  if (b.delivery_mode === "c_section") return ALL_DAYS.filter((d) => d >= 7);
  if (b.delivery_place === "public" || b.delivery_place === "private") return ALL_DAYS.filter((d) => d >= 3);
  return ALL_DAYS.slice();
}

/**
 * Status of every scheduled day.
 * @param b beneficiary (delivery_date, delivery_place, delivery_mode)
 * @param doneDays visit days that already have a confirmed visit
 * @returns [{ day, date, status }] with status one of done | due | overdue | missed | upcoming
 */
export function visitPlan(b, doneDays = [], today = isoDate()) {
  const now = babyDay(b.delivery_date, today);
  const days = scheduledDays(b);
  const done = new Set(doneDays);
  // The visit that is "current": the latest scheduled day already reached.
  const current = days.filter((d) => d <= now).at(-1);
  return days.map((day) => {
    let status;
    if (done.has(day)) status = "done";
    else if (day > now) status = "upcoming";
    else if (day === now) status = "due";
    else if (day === current && now <= LAST_ACTIONABLE_DAY) status = "overdue";
    else status = "missed";
    return { day, date: dateForDay(b.delivery_date, day), status };
  });
}

/** The visit the worker should do now: today's due visit, else the overdue one, else null. */
export function actionableVisit(b, doneDays = [], today = isoDate()) {
  const plan = visitPlan(b, doneDays, today);
  return plan.find((v) => v.status === "due") || plan.find((v) => v.status === "overdue") || null;
}

/** Next visit after today that is not done yet, or null when the series is finished. */
export function nextVisit(b, doneDays = [], today = isoDate()) {
  return visitPlan(b, doneDays, today).find((v) => v.status === "upcoming") || null;
}
