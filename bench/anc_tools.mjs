// The ANC form as FunctionGemma functions (one per section), shared by the bench and the
// fine-tuning data, so training and testing use exactly the same prompt.
// `node bench/anc_tools.mjs` writes bench/anc_tools.json for the Python training script.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
export const template = JSON.parse(readFileSync(new URL("frontend/assets/anc_home_visit.v1.json", root), "utf8"));

export const sectionFields = (id) => template.sections.find((s) => s.id === id).fields.filter((f) => !f.auto && !f.worker_only);
export const SECTIONS = ["A", "B", "C", "E"];
export const FN_NAME = { A: "record_pregnancy_care", B: "record_danger_signs", C: "record_checkup_results", E: "record_birth_preparedness" };
const FN_DESC = {
  A: "Record the pregnant woman's ANC check-up, tablets, TT injection, meals and baby movement. Only include what was said.",
  B: "Record pregnancy danger signs the woman has or does not have. Only include signs that were mentioned.",
  C: "Record check-up results: weight, blood pressure, haemoglobin. Only include numbers that were said.",
  E: "Record birth preparedness: planned place of birth, transport, money, scheme registration. Only include what was said.",
};

function paramSchema(f) {
  const range = f.min !== undefined ? ` (${f.min} to ${f.max}${f.unit ? ` ${f.unit}` : ""})` : "";
  if (f.type === "yes_no") return { type: "string", enum: ["yes", "no", "unknown"], description: `${f.label_en} yes, no, or unknown if she does not know` };
  if (f.type === "choice") return { type: "string", enum: f.options.map((o) => o.value), description: `${f.label_en} ${f.options.map((o) => `${o.value} = ${o.label_en}`).join("; ")}` };
  if (f.type === "integer") return { type: "integer", description: `${f.label_en}${range}` };
  return { type: "number", description: `${f.label_en}${range}` };
}

export const tools = Object.fromEntries(
  SECTIONS.map((id) => [
    id,
    [{ type: "function", function: { name: FN_NAME[id], description: FN_DESC[id], parameters: { type: "object", properties: Object.fromEntries(sectionFields(id).map((f) => [f.key, paramSchema(f)])), required: [] } } }],
  ]),
);

export const DEVELOPER = "You are a model that can do function calling with the following functions";
export const userText = (t, prompt = "instructed") =>
  prompt === "plain" ? t : `The health worker said this during a pregnancy home visit. Record only what was said: "${t}"`;

if (process.argv[1]?.endsWith("anc_tools.mjs")) {
  writeFileSync(new URL("bench/anc_tools.json", root), JSON.stringify({ developer: DEVELOPER, user_prefix: userText("{t}"), fn_name: FN_NAME, tools, fields: Object.fromEntries(SECTIONS.map((s) => [s, sectionFields(s)])) }, null, 1) + "\n");
  console.log("wrote bench/anc_tools.json");
}
