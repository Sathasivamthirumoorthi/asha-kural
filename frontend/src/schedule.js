// Visit schedules: HBNC (newborn) by baby's day, ANC (pregnancy) by week of pregnancy.
// Pure functions, no DOM; tested in frontend/tests/schedule.test.mjs and anc.test.mjs.
// A plan item is {day, date, status}; for ANC, `day` is the check-up number (1-4) and `due_by` the window's end.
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
  if (isAnc(b)) return ancPlan(b, doneDays, today);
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

// ---------------------------------------------------------------- ANC (pregnancy)

export const ANC_TEMPLATE_ID = "anc_home_visit";
export const isAnc = (b) => b?.program === ANC_TEMPLATE_ID;

// Must match `visit_windows` in assets/anc_home_visit.v1.json (a test checks).
export const ANC_WINDOWS = [
  { n: 1, from_week: 0, to_week: 12 },
  { n: 2, from_week: 14, to_week: 26 },
  { n: 3, from_week: 28, to_week: 34 },
  { n: 4, from_week: 36, to_week: 40 },
];
const LAST_ANC_WEEK = 42; // after this she has delivered: no ANC visit is due

/** Completed weeks of pregnancy from the first day of the last period. */
export function pregnancyWeek(lmpDate, today = isoDate()) {
  return Math.floor((toUtcDays(today) - toUtcDays(lmpDate)) / 7);
}

/** Expected date of delivery: LMP + 280 days. */
export const eddFrom = (lmpDate) => addDays(lmpDate, 280);

/** ANC check-ups 1-4: due inside their week window; the latest window reached stays "overdue" until done. */
export function ancPlan(b, doneDays = [], today = isoDate()) {
  const week = pregnancyWeek(b.lmp_date, today);
  const done = new Set(doneDays);
  const current = ANC_WINDOWS.filter((w) => w.from_week <= week).at(-1)?.n;
  return ANC_WINDOWS.map((w) => {
    let status;
    if (done.has(w.n)) status = "done";
    else if (week < w.from_week) status = "upcoming";
    else if (week <= w.to_week) status = "due";
    else if (w.n === current && week <= LAST_ANC_WEEK) status = "overdue";
    else status = "missed";
    const start = addDays(b.lmp_date, w.from_week * 7);
    return { day: w.n, date: start, due_by: addDays(b.lmp_date, w.to_week * 7), status };
  });
}
