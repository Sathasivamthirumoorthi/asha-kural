// Supervisor dashboard: one row per ASHA with her visits due, overdue, referred and verified.
// Pure function over what the server already sends the ANM (/api/team, /api/beneficiaries, /api/visits).
// Tested in frontend/tests/team_board.test.mjs.

import { isoDate, visitPlan } from "./schedule.js";
import { hasPlace } from "./proof.js";

const isRefer = (v) => (v.danger_matches ?? []).some((m) => m.kind === "refer");

/**
 * @param team [{id, name, area}] the ANM's ASHAs
 * @param beneficiaries cards with asha_id (newborn or pregnancy)
 * @param visits visit summaries with asha_id, superseded, verified_at, proof
 * @returns per ASHA: counts plus `todo` (due/overdue visits, overdue first)
 */
export function teamBoard(team, beneficiaries, visits, today = isoDate()) {
  const live = visits.filter((v) => !v.superseded);
  const month = today.slice(0, 7);
  return team.map((a) => {
    const mothers = beneficiaries.filter((b) => b.asha_id === a.id);
    const mine = live.filter((v) => v.asha_id === a.id);
    const todo = [];
    for (const b of mothers) {
      const doneDays = mine.filter((v) => v.beneficiary_id === b.id).map((v) => v.visit_day);
      let plan = [];
      try {
        plan = visitPlan(b, doneDays, today);
      } catch {
        continue; // a card without its schedule date
      }
      for (const p of plan) {
        if (p.status === "due" || p.status === "overdue") todo.push({ beneficiary_id: b.id, mother_name: b.mother_name, program: b.program, day: p.day, status: p.status });
      }
    }
    todo.sort((x, y) => (x.status === y.status ? 0 : x.status === "overdue" ? -1 : 1));
    const referred = mine.filter(isRefer);
    const thisMonth = mine.filter((v) => (v.visit_date ?? "").startsWith(month));
    return {
      id: a.id,
      name: a.name,
      area: a.area,
      mothers: mothers.length,
      due: todo.filter((t) => t.status === "due").length,
      overdue: todo.filter((t) => t.status === "overdue").length,
      todo,
      referred: referred.length,
      referredOpen: referred.filter((v) => !v.verified_at).length,
      doneThisMonth: thisMonth.length,
      verifiedThisMonth: thisMonth.filter((v) => v.verified_at).length,
      noPlaceThisMonth: thisMonth.filter((v) => !hasPlace(v.proof)).length,
    };
  });
}

/** Totals across the team for the top figures. */
export function teamTotals(board) {
  const sum = (k) => board.reduce((n, r) => n + r[k], 0);
  return { due: sum("due"), overdue: sum("overdue"), referredOpen: sum("referredOpen"), doneThisMonth: sum("doneThisMonth"), verifiedThisMonth: sum("verifiedThisMonth") };
}
