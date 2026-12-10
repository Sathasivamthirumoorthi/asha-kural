// Training data for fine-tuning FunctionGemma on the ANC form (English input, as Whisper's
// translate mode gives it). Writes bench/train/anc_train.jsonl: {section, text, expected}.
//
// Different wording from the test set (bench/anc_transcripts.json): any clause found in a test
// transcript is dropped, so the test stays fair. Includes many "not said" cases (other sections'
// answers, small talk, empty calls) to teach the model to leave fields empty.
//
// Usage: node bench/make_train_data.mjs [--n 1600] [--seed 7]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const N = Number(args.includes("--n") ? args[args.indexOf("--n") + 1] : 1600);
let seed = Number(args.includes("--seed") ? args[args.indexOf("--seed") + 1] : 7);
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const shuffle = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

// yes / no / unknown phrasings (Whisper-translate English: short, plain, sometimes clumsy)
const YN = {
  anc_checkup_done: {
    yes: ["She has gone to the hospital for checkup", "Checkup done at PHC", "She went to the village health day and got checked", "ANC checkup is done", "She got her checkup done last week", "Went to hospital for checking"],
    no: ["She did not go for checkup", "Checkup not done", "She has not gone to hospital for checking", "No checkup this month", "ANC checkup is pending"],
    unknown: ["Don't know whether she went for checkup", "Not sure if checkup was done"],
  },
  ifa_daily: {
    yes: ["She is eating the iron tablet daily", "Iron tablets she is taking every day", "Daily she is taking the red tablet", "IFA tablet taken regularly", "She takes iron pill every day"],
    no: ["She is not eating iron tablet", "Iron tablet she is not taking", "She is not taking IFA tablet regularly", "Iron tablets not taken", "She left the iron tablets"],
    unknown: ["Not sure about iron tablets", "She does not remember about iron tablet"],
  },
  calcium_daily: {
    yes: ["Calcium tablet she is eating daily", "She is taking calcium every day", "Calcium tablets taken daily", "White calcium tablet she takes"],
    no: ["Calcium tablet not taking", "She is not eating calcium tablet", "No calcium tablets", "She did not take calcium"],
    unknown: ["Not sure about calcium", "Calcium tablet she doesn't remember"],
  },
  baby_moving: {
    yes: ["Baby is moving", "Baby movement is there", "Child is moving in the stomach", "She feels baby kicking", "Baby movements are normal"],
    no: ["Baby is not moving", "No baby movement", "Child is not moving inside", "Baby movement is not there since morning", "She cannot feel the baby moving"],
    unknown: ["Don't know about baby movement", "She is not sure if baby moves"],
  },
  bleeding: {
    yes: ["Bleeding is there", "She is having bleeding", "Blood is coming", "There is bleeding from vagina", "Some spotting and bleeding"],
    no: ["Bleeding is not there", "No bleeding is there", "She is not having bleeding", "There is no blood coming", "Blood is not coming"],
    unknown: ["Not sure if there is bleeding", "Bleeding she is not sure"],
  },
  headache_vision: {
    yes: ["She has severe headache", "Head pain is very much and eyes are blurry", "Vision is blurred", "Strong headache is there"],
    no: ["Headache is not there", "No head pain and eyes are fine", "She does not have headache", "Eyes are clear, no head pain"],
    unknown: ["Not sure about headache"],
  },
  fits: {
    yes: ["She had convulsions", "Fits came", "She fainted", "She had a seizure yesterday"],
    no: ["Fits did not come", "No fainting", "She did not have any seizure", "No convulsions"],
    unknown: ["Don't know about fits"],
  },
  swelling: {
    yes: ["Swelling is there in face", "Hands and face are swollen", "Body is swollen", "Legs and face swelling is there"],
    no: ["Swelling is not there", "There is no swelling in face or hands", "Body is not swollen", "Face is not swollen"],
    unknown: ["Not sure about swelling"],
  },
  fever: {
    yes: ["She has fever", "Fever is there for 3 days", "High temperature is there", "Fever came yesterday"],
    no: ["Fever is not there", "She does not have fever", "Temperature is normal", "No temperature"],
    unknown: ["Not sure about fever", "Fever she doesn't know"],
  },
  abdominal_pain: {
    yes: ["Stomach pain is there", "Severe pain in stomach", "She has lot of abdominal pain", "Lower stomach is paining a lot"],
    no: ["Stomach pain is not there", "No pain in abdomen", "She does not have stomach pain", "Stomach is fine, no pain"],
    unknown: ["Not sure about stomach pain"],
  },
  leaking_water: {
    yes: ["Water is coming from vagina", "Water is leaking", "Water broke", "Fluid is coming out"],
    no: ["Water is not coming", "No fluid leaking", "Water has not broken", "No leaking"],
    unknown: ["Not sure about water leaking"],
  },
  breathless: {
    yes: ["She is getting breathless", "Breathing difficulty is there", "She is very tired and breathless while working", "Short of breath"],
    no: ["Breathing is normal", "No breathing difficulty", "She is not breathless", "No shortness of breath"],
    unknown: ["Not sure about breathing"],
  },
  very_pale: {
    yes: ["She is looking very pale", "Eyes and tongue are white", "Palms are very pale", "She looks very white and weak"],
    no: ["She is not pale", "No paleness", "Colour is normal", "Eyes are not pale"],
    unknown: ["Not sure if she is pale"],
  },
  transport_ready: {
    yes: ["She knows the 108 number", "Ambulance number she knows", "Vehicle is ready to go to hospital", "She will call 108 ambulance"],
    no: ["Ambulance number she doesn't know", "Transport is not arranged", "No vehicle arranged", "108 number she doesn't know"],
    unknown: ["Not sure about transport"],
  },
  money_saved: {
    yes: ["Money is saved for delivery", "They have kept money aside", "Some money is ready for delivery", "Savings are there for delivery"],
    no: ["No money saved", "Money is not ready", "They have not saved any money", "No savings for delivery"],
    unknown: ["Not sure about money"],
  },
  benefit_registered: {
    yes: ["Registered in the scheme", "She has registered for PMMVY", "Name is registered for the government scheme", "Scheme registration is done"],
    no: ["Not registered in scheme", "Scheme registration not done", "She has not registered for PMMVY", "Not enrolled in any scheme"],
    unknown: ["Not sure about scheme registration"],
  },
};

const CHOICE = {
  td_dose: {
    none: ["No TT injection taken", "TT injection not given yet", "She has not taken any tetanus injection"],
    td1: ["One TT injection is done", "First tetanus injection taken", "TT 1 given", "She took one TT dose"],
    td2_or_booster: ["Two TT injections done", "Both tetanus injections taken", "TT 2 also given", "Second TT dose completed", "Booster TT taken"],
  },
  birth_place_planned: {
    public: ["Delivery will be in government hospital", "She will go to GH for delivery", "Delivery at PHC", "Planning to deliver at government hospital"],
    private: ["Delivery in private hospital", "She will go to private hospital", "Planning private nursing home"],
    not_decided: ["Not decided where to deliver", "Place of delivery not fixed", "Still thinking about hospital for delivery"],
  },
};

const WORD = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six" };
const NUM = {
  meals_per_day: { make: () => int(1, 6), say: [(n) => `She eats ${n} times a day`, (n) => `Food ${n} times daily`, (n) => `${n} meals per day`, (n) => `Eating ${WORD[n]} times`, (n) => `She takes food ${n} times`] },
  weight_kg: { make: () => int(70, 180) / 2, say: [(n) => `Weight ${n} kg`, (n) => `Her weight is ${n} kilos`, (n) => `${n} kilo weight`, (n) => `Weight is ${n}`] },
  hb_g_dl: { make: () => int(50, 140) / 10, say: [(n) => `Hb ${n}`, (n) => `Hemoglobin is ${n}`, (n) => `HB level ${n}`, (n) => `Blood level ${n} grams`] },
};
const BP_SAY = [(s, d) => `BP ${s} by ${d}`, (s, d) => `Blood pressure ${s}/${d}`, (s, d) => `BP is ${s} over ${d}`, (s, d) => `Pressure ${s} ${d}`];
const makeBp = () => {
  const s = int(18, 34) * 5;
  return [s, Math.min(int(10, 23) * 5, s - 20)];
};
const SORRY = ["no,", "sorry,", "I mean", "no no,", "not that,"];
const CHAT = ["She is fine", "Husband is working outside", "She is in 6th month", "Mother-in-law was at home", "Visit was in the afternoon", "She is happy", "First pregnancy", "She is in 8th month"];

const SECTIONS = {
  A: ["anc_checkup_done", "ifa_daily", "calcium_daily", "td_dose", "meals_per_day", "baby_moving"],
  B: ["bleeding", "headache_vision", "fits", "swelling", "fever", "abdominal_pain", "leaking_water", "breathless", "very_pale"],
  C: ["weight_kg", "bp", "hb_g_dl"],
  E: ["birth_place_planned", "transport_ready", "money_saved", "benefit_registered"],
};

function clause(key, { correction = false, unknown = false } = {}) {
  if (key === "bp") {
    const [s, d] = makeBp();
    const say = pick(BP_SAY);
    if (correction) {
      let [s0, d0] = makeBp();
      while (s0 === s) [s0, d0] = makeBp();
      return { text: `${say(s0, d0)}, ${pick(SORRY)} ${say(s, d)}`, expected: { bp_systolic: s, bp_diastolic: d } };
    }
    return { text: say(s, d), expected: { bp_systolic: s, bp_diastolic: d } };
  }
  if (NUM[key]) {
    const n = NUM[key].make();
    const say = pick(NUM[key].say);
    const sayOk = key === "meals_per_day" && !WORD[n] ? NUM[key].say[0] : say;
    if (correction) {
      let n0 = NUM[key].make();
      while (n0 === n) n0 = NUM[key].make();
      return { text: `${NUM[key].say[0](n0)}, ${pick(SORRY)} ${n}`, expected: { [key]: n } };
    }
    return { text: sayOk(n), expected: { [key]: n } };
  }
  if (CHOICE[key]) {
    const v = pick(Object.keys(CHOICE[key]));
    return { text: pick(CHOICE[key][v]), expected: { [key]: v } };
  }
  const f = YN[key];
  if (unknown) return { text: pick(f.unknown), expected: { [key]: "unknown" } };
  const yes = rnd() < 0.5;
  if (correction) return { text: `${pick(yes ? f.no : f.yes)}, ${pick(SORRY)} ${pick(yes ? f.yes : f.no).toLowerCase()}`, expected: { [key]: yes ? "yes" : "no" } };
  return { text: pick(yes ? f.yes : f.no), expected: { [key]: yes ? "yes" : "no" } };
}

// Drop anything that also appears in a test transcript.
const testText = JSON.parse(readFileSync(new URL("./anc_transcripts.json", import.meta.url), "utf8")).items.map((x) => x.transcript.toLowerCase());
const inTest = (t) => t.length > 6 && testText.some((x) => x.includes(t.toLowerCase()));
let dropped = 0;

const order = shuffle(Array.from({ length: N }, (_, i) => ["A", "B", "C", "E"][i % 4]));
const rows = [];
for (const section of order) {
  const parts = [];
  const expected = {};
  const empty = rnd() < 0.05;
  if (!empty) {
    const keys = shuffle(SECTIONS[section]).slice(0, int(1, Math.min(5, SECTIONS[section].length)));
    const corrAt = rnd() < 0.15 ? int(0, keys.length - 1) : -1;
    const unkAt = rnd() < 0.15 ? int(0, keys.length - 1) : -1;
    keys.forEach((k, j) => {
      const c = clause(k, { correction: j === corrAt, unknown: j === unkAt && YN[k] && j !== corrAt });
      parts.push(c.text);
      Object.assign(expected, c.expected);
    });
  }
  // Not for this section: other sections' answers and small talk (must be ignored).
  if (empty || rnd() < 0.25) {
    const other = pick(Object.keys(SECTIONS).filter((s) => s !== section));
    parts.splice(int(0, parts.length), 0, clause(pick(SECTIONS[other])).text);
  }
  if (empty || rnd() < 0.2) parts.splice(int(0, parts.length), 0, pick(CHAT));
  if (parts.some(inTest)) {
    dropped++;
    continue;
  }
  const join = pick([". ", ", ", ". ", " and "]);
  let text = parts.join(join);
  if (rnd() < 0.3) text = text.toLowerCase();
  if (rnd() < 0.5) text += ".";
  rows.push({ section, text, expected });
}

mkdirSync(new URL("./train/", import.meta.url), { recursive: true });
writeFileSync(new URL("./train/anc_train.jsonl", import.meta.url), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(`${rows.length} training rows (${dropped} dropped for overlapping the test set) · empty calls ${rows.filter((r) => !Object.keys(r.expected).length).length}`);
