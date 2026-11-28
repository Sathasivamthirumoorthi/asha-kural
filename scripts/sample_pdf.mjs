// Fill the official PDF for 3 synthetic test visits (alignment check, deck screenshots).
// Usage: node scripts/sample_pdf.mjs <out_dir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fillVisitPdf } from "../frontend/src/pdf_fill.js";

const require = createRequire(import.meta.url);
const PDFLib = require("../frontend/vendor/pdf-lib.min.js");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root));
const template = JSON.parse(read("frontend/assets/hbnc_home_visit.v1.json"));
const blankPdf = new Uint8Array(read("frontend/assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf"));
const demo = JSON.parse(read("frontend/assets/demo_beneficiaries.json")).beneficiaries;
const out = process.argv[2] ?? "sample-pdfs";
mkdirSync(out, { recursive: true });

const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const BIRTH = "2026-11-22";
const person = (id, extra = {}) => {
  const b = demo.find((x) => x.id.endsWith(id));
  return { ...b, delivery_date: addDays(BIRTH, 0), discharge_date_mother: addDays(BIRTH, 2), discharge_date_baby: addDays(BIRTH, 2), ...extra };
};
const visit = (day, values, at = "10:00") => ({ visit_day: day, confirmed_at: `${addDays(BIRTH, day - 1)}T${at}:00Z`, values: { visit_date: addDays(BIRTH, day - 1), asha_name: "Selvi", ...values } });

const cases = {
  // 1. Low-weight baby, day 7 after day 3: referral ticked by the worker, breath count, don't know.
  "1_meena_day7_low_weight": {
    b: person("004"),
    visits: [
      visit(3, { baby_alive: "yes", mother_meals_per_day: 4, mother_pads_per_day: 3, baby_kept_warm: "yes", baby_fed_properly: "yes", baby_cry_or_low_urine: "no", mother_temp_f: 98.6, baby_weight_kg: 1.85, baby_temp_f: 97.8, baby_jaundice: "no" }),
      visit(7, {
        baby_alive: "yes", mother_meals_per_day: 3, mother_pads_per_day: 2, baby_kept_warm: "yes", baby_fed_properly: "no", baby_cry_or_low_urine: "no",
        mother_temp_f: 98.4, mother_foul_discharge_fever: "no", mother_abnormal_speech_fits: "no", mother_low_milk: "yes", mother_breast_problem: "no",
        baby_eyes_pus: "no", baby_weight_kg: 1.7, baby_temp_f: 97.2, baby_jaundice: "unknown", baby_bcg: "yes", baby_opv: "yes", baby_hepb: "no",
        baby_referred: "yes", baby_referral_date: addDays(BIRTH, 6), baby_referral_reason: "Weight 1.7 kg, not gaining", baby_referral_place: "SNCU Thiruvallur",
        mother_referred: "no",
        sepsis_limbs_limp: "no", sepsis_feeding_less: "yes", sepsis_cry_weak: "no", sepsis_abdomen_vomit: "no", sepsis_cold_or_fever: "no",
        sepsis_chest_indrawing: "no", breath_count_per_min: 66, sepsis_fast_breathing: "yes", sepsis_umbilical_pus: "no",
      }),
    ],
  },
  // 2. Healthy baby across days 3, 7, 14 (series in one PDF), DPT and notes in the name block.
  "2_priya_days_3_7_14": {
    b: person("005"),
    visits: [3, 7, 14].map((d, i) =>
      visit(d, {
        baby_alive: "yes", mother_meals_per_day: 4, mother_pads_per_day: [4, 2, 1][i], baby_kept_warm: "yes", baby_fed_properly: "yes", baby_cry_or_low_urine: "no",
        mother_temp_f: 98.6, mother_foul_discharge_fever: "no", mother_abnormal_speech_fits: "no", mother_low_milk: "no", mother_breast_problem: i === 1 ? "yes" : "no",
        baby_eyes_pus: "no", baby_weight_kg: [2.45, 2.55, 2.8][i], baby_temp_f: [98.2, 98.4, 98.6][i], baby_jaundice: "no", baby_bcg: "yes", baby_opv: "yes", baby_hepb: "yes",
        baby_referred: "no", mother_referred: "no",
        sepsis_limbs_limp: "no", sepsis_feeding_less: "no", sepsis_cry_weak: "no", sepsis_abdomen_vomit: "no", sepsis_cold_or_fever: "no",
        sepsis_chest_indrawing: "no", breath_count_per_min: [48, 44, 42][i], sepsis_fast_breathing: "no", sepsis_umbilical_pus: "no",
        dpt1_received: "no", worker_notes: i === 2 ? "Gaining well" : null, facilitator_name: "Revathi ANM",
      }),
    ),
  },
  // 3. Home delivery, day 1, newborn death: death details in A1, baby questions blank, mother examined.
  "3_kavitha_day1_death": {
    b: person("001"),
    visits: [visit(1, { baby_alive: "no", baby_death_date: addDays(BIRTH, 0), baby_death_time: "05:30", baby_death_place: "Home", mother_meals_per_day: 2, mother_pads_per_day: 6, mother_temp_f: 100.4, mother_foul_discharge_fever: "no", mother_abnormal_speech_fits: "no", mother_referred: "yes", mother_referral_date: addDays(BIRTH, 0), mother_referral_reason: "More than 5 pads", mother_referral_place: "PHC Pudur" })],
  },
};

for (const [name, c] of Object.entries(cases)) {
  const bytes = await fillVisitPdf({ PDFLib, template, beneficiary: c.b, visits: c.visits, blankPdf, generatedAt: new Date("2026-11-29T00:00:00Z") });
  writeFileSync(`${out}/${name}.pdf`, bytes);
  console.log(`${out}/${name}.pdf (${Math.round(bytes.length / 1024)} KB)`);
}
