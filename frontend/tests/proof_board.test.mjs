// Proof of visit (time and place) and the supervisor's per-ASHA dashboard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPlace, hasPlace, mapLink, placeFrom, proofText } from "../src/proof.js";
import { teamBoard, teamTotals } from "../src/team_board.js";
import { addDays } from "../src/schedule.js";

const fakeGeo = (fn) => ({ getCurrentPosition: fn });

test("place from GPS is rounded; failures say why, and never block saving", async () => {
  assert.deepEqual(placeFrom({ latitude: 11.016845, longitude: 76.955832, accuracy: 18.4 }), { place: "gps", lat: 11.01685, lon: 76.95583, accuracy_m: 18 });
  assert.equal(placeFrom({ latitude: 200, longitude: 0 }).place, "unavailable");
  assert.equal((await getPlace({ geo: fakeGeo((ok) => ok({ coords: { latitude: 11, longitude: 77, accuracy: 30 } })) })).place, "gps");
  assert.deepEqual(await getPlace({ geo: fakeGeo((_, err) => err({ code: 1 })) }), { place: "denied" });
  assert.deepEqual(await getPlace({ geo: null }), { place: "unavailable" });
  assert.deepEqual(await getPlace({ geo: fakeGeo(() => {}), timeoutMs: 10 }), { place: "timeout" }); // never answers
});

test("proof text and map link", () => {
  const p = { at: "2026-12-09T05:12:00Z", place: "gps", lat: 11.01685, lon: 76.95583, accuracy_m: 18 };
  assert.ok(hasPlace(p));
  assert.equal(proofText(p), "Place saved (±18 m)");
  assert.match(mapLink(p), /mlat=11.01685&mlon=76.95583/);
  assert.equal(proofText({ at: "x", place: "denied" }), "No place: location permission was off");
  assert.equal(mapLink({ place: "denied" }), null);
  assert.match(proofText(undefined), /before this feature/);
});

test("team board: due, overdue, referrals and this month's checked visits per ASHA", () => {
  const today = "2026-12-09";
  const team = [{ id: "asha-1", name: "Selvi", area: "A" }, { id: "asha-2", name: "Valli", area: "B" }];
  const mothers = [
    { id: "m1", asha_id: "asha-1", mother_name: "Kavitha", delivery_date: addDays(today, -6), delivery_place: "public" }, // day 7: due
    { id: "m2", asha_id: "asha-1", mother_name: "Saranya", program: "anc_home_visit", lmp_date: addDays(today, -30 * 7) }, // week 30: ANC 3 due
    { id: "m3", asha_id: "asha-2", mother_name: "Priya", delivery_date: addDays(today, -15), delivery_place: "public" }, // day 16: day 14 overdue
    { id: "m4", asha_id: "asha-2", mother_name: "No date" }, // broken card: skipped, not a crash
  ];
  const gps = { at: "x", place: "gps", lat: 11, lon: 77 };
  const visits = [
    { id: "v1", asha_id: "asha-1", beneficiary_id: "m1", visit_day: 3, visit_date: "2026-12-06", verified_at: "2026-12-07", proof: gps },
    { id: "v2", asha_id: "asha-1", beneficiary_id: "m2", visit_day: 2, visit_date: "2026-11-02", danger_matches: [{ kind: "refer" }] },
    { id: "v3", asha_id: "asha-2", beneficiary_id: "m3", visit_day: 3, visit_date: "2026-11-27", proof: { at: "x", place: "denied" } },
    { id: "v4", asha_id: "asha-2", beneficiary_id: "m3", visit_day: 7, visit_date: "2026-12-01", superseded: true },
  ];
  const [selvi, valli] = teamBoard(team, mothers, visits, today);
  assert.equal(selvi.mothers, 2);
  assert.equal(selvi.due, 2);
  assert.equal(selvi.overdue, 0);
  assert.equal(selvi.referredOpen, 1);
  assert.deepEqual([selvi.doneThisMonth, selvi.verifiedThisMonth, selvi.noPlaceThisMonth], [1, 1, 0]);
  assert.equal(valli.overdue, 1); // day 14 is the latest visit reached and not done (a replaced entry never counts)
  assert.equal(valli.todo[0].status, "overdue");
  assert.equal(valli.doneThisMonth, 0);
  assert.deepEqual(teamTotals([selvi, valli]), { due: 2, overdue: 1, referredOpen: 1, doneThisMonth: 1, verifiedThisMonth: 1 });
});
