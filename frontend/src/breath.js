// Breath count -> E7 "Respiratory rate more than 60 per minute" (the form's rule: > 60).
//
// A count of exactly 60 is on the line: the app does not answer E7 from it. The ASHA counts three
// more times; the rounded average is saved as the count, the three counts are kept with the visit
// (capture.breath_counts), and E7 is answered from the average by the form's rule (an average of
// exactly 60 is "no", as the form says "more than 60").

export const RECOUNTS = 3;
const LINE = 60;

/** Rounded average of the counts. */
export const averageOf = (counts) => Math.round(counts.reduce((a, b) => a + b, 0) / counts.length);

/** Three counts that give this average (a typed or spoken new count makes them stale). */
export const isRecount = (count, counts) => Array.isArray(counts) && counts.length >= RECOUNTS && averageOf(counts) === count;

/**
 * E7 from the count: "yes" / "no", null when exactly 60 still needs three counts,
 * undefined when there is no count (E7 is then asked as usual).
 */
export function fastBreathing(count, counts) {
  if (typeof count !== "number") return undefined;
  if (count === LINE && !isRecount(count, counts)) return null;
  return count > LINE ? "yes" : "no";
}

/** The count as written under E7 on the PDF: "62/min", or "avg 60/min (61,60,59)". */
export function breathText(count, counts) {
  if (typeof count !== "number") return null;
  return isRecount(count, counts) ? `avg ${count}/min (${counts.join(",")})` : `${count}/min`;
}
