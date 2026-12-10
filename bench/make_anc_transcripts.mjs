// Builds bench/anc_transcripts.json: 100 labelled ANC (pregnancy) visit transcripts for the
// FunctionGemma bench. Synthetic: written from phrase lists, not real visits. The Tamil needs a
// native speaker's review before the numbers are quoted anywhere.
//
// Mix: 50 English (as Whisper's translate mode would give), 25 Tamil, 25 Tamil-English.
// Each item: 1-4 fields said; everything not said must stay empty. Some items add a
// correction ("no wait..."), a "not sure" answer or small talk.
//
// Usage: node bench/make_anc_transcripts.mjs
import { writeFileSync } from "node:fs";

// Seeded random numbers, so the file is the same on every run.
let seed = 20261209;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const shuffle = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

const TA_NUM = { 1: "ஒன்னு", 2: "ரெண்டு", 3: "மூணு", 4: "நாலு", 5: "அஞ்சு", 6: "ஆறு", 7: "ஏழு", 8: "எட்டு", 9: "ஒன்பது", 10: "பத்து", 11: "பதினொன்னு", 12: "பன்னிரண்டு" };
const taDec = (x) => (Number.isInteger(x) ? TA_NUM[x] : `${TA_NUM[Math.floor(x)]} புள்ளி ${TA_NUM[Math.round((x % 1) * 10)]}`);

// yes/no fields: [yes, no] phrases per language; unknown only where it reads naturally.
const YN = {
  anc_checkup_done: {
    en: [["she went for her check-up at the health centre", "she attended the VHSND check-up this month"], ["she has not gone for the check-up yet", "she missed her check-up"]],
    ta: [["ஹெல்த் சென்டர்ல செக்கப் போயிட்டு வந்தாங்க"], ["இன்னும் செக்கப் போகல"]],
    mix: [["checkup போயிட்டு வந்தாங்க"], ["checkup இன்னும் போகல"]],
  },
  ifa_daily: {
    en: [["she takes the iron tablet every day", "she is taking one iron folic acid tablet daily"], ["she is not taking the iron tablets", "she stopped the iron tablets because of vomiting"]],
    ta: [["தினமும் இரும்புச்சத்து மாத்திரை சாப்பிடுறாங்க"], ["இரும்புச்சத்து மாத்திரை சாப்பிடல"]],
    mix: [["iron tablet daily சாப்பிடுறாங்க"], ["iron tablet சாப்பிடல"]],
    unknown: { en: "she is not sure if she takes the iron tablet every day", ta: "இரும்புச்சத்து மாத்திரை பத்தி சரியா தெரியல", mix: "iron tablet பத்தி சரியா தெரியல" },
  },
  calcium_daily: {
    en: [["she takes calcium tablets daily"], ["she is not taking calcium tablets"]],
    ta: [["கால்சியம் மாத்திரை தினமும் சாப்பிடுறாங்க"], ["கால்சியம் மாத்திரை சாப்பிடுறது இல்ல"]],
    mix: [["calcium tablet daily போடுறாங்க"], ["calcium tablet எடுக்கல"]],
  },
  baby_moving: {
    en: [["the baby is moving well", "she feels the baby kicking as usual"], ["she says the baby is not moving", "the baby has not moved since yesterday"]],
    ta: [["குழந்தை நல்லா அசையுது"], ["குழந்தை அசையவே இல்ல"]],
    mix: [["baby movement நல்லா இருக்கு"], ["baby movement இல்ல"]],
    unknown: { en: "she cannot say whether the baby is moving", ta: "குழந்தை அசையுதான்னு தெரியல", mix: "baby movement பத்தி தெரியல" },
  },
  bleeding: {
    en: [["she has some bleeding from below", "there was bleeding yesterday"], ["no bleeding", "there is no bleeding"]],
    ta: [["ரத்தப்போக்கு இருக்கு"], ["ரத்தப்போக்கு இல்ல"]],
    mix: [["bleeding இருக்கு"], ["bleeding இல்ல"]],
    unknown: { en: "she is not sure about bleeding", ta: "ரத்தப்போக்கு பத்தி தெரியல", mix: "bleeding பத்தி தெரியல" },
  },
  headache_vision: {
    en: [["she has a severe headache and her vision is blurred"], ["no headache", "she has no headache or eye problem"]],
    ta: [["கடுமையான தலைவலி, கண் மங்கலா தெரியுது"], ["தலைவலி இல்ல"]],
    mix: [["heavy headache இருக்கு"], ["headache இல்ல"]],
  },
  fits: {
    en: [["she had fits last night", "she fainted twice"], ["no fits or fainting"]],
    ta: [["வலிப்பு வந்துச்சு"], ["வலிப்பு மயக்கம் எதுவும் இல்ல"]],
    mix: [["fits வந்துச்சு"], ["fits இல்ல"]],
  },
  swelling: {
    en: [["her face and hands are swollen"], ["no swelling", "there is no swelling anywhere"]],
    ta: [["முகம் கை வீங்கியிருக்கு"], ["வீக்கம் இல்ல"]],
    mix: [["face swelling இருக்கு"], ["swelling இல்ல"]],
  },
  fever: {
    en: [["she has had fever for three days", "she has high fever"], ["no fever"]],
    ta: [["மூணு நாளா காய்ச்சல்"], ["காய்ச்சல் இல்ல"]],
    mix: [["fever இருக்கு"], ["fever இல்ல"]],
    unknown: { en: "she does not know if she had fever", ta: "காய்ச்சல் இருந்துச்சான்னு தெரியல", mix: "fever இருந்துச்சான்னு தெரியல" },
  },
  abdominal_pain: {
    en: [["she has severe stomach pain"], ["no stomach pain"]],
    ta: [["வயிறு ரொம்ப வலிக்குது"], ["வயிறு வலி இல்ல"]],
    mix: [["stomach pain அதிகமா இருக்கு"], ["stomach pain இல்ல"]],
  },
  leaking_water: {
    en: [["water is leaking from below"], ["no water leaking"]],
    ta: [["தண்ணி கசியுது"], ["தண்ணி கசிவு இல்ல"]],
    mix: [["water leak ஆகுது"], ["water leak இல்ல"]],
  },
  breathless: {
    en: [["she gets breathless doing housework"], ["her breathing is fine"]],
    ta: [["வேலை செஞ்சா மூச்சு வாங்குது"], ["மூச்சு திணறல் இல்ல"]],
    mix: [["breathing problem இருக்கு"], ["breathing problem இல்ல"]],
  },
  very_pale: {
    en: [["her eyelids and palms look very pale"], ["she does not look pale"]],
    ta: [["கண் இமை உள்ள ரொம்ப வெளுப்பா இருக்கு"], ["வெளுப்பு இல்ல"]],
    mix: [["ரொம்ப pale ஆ இருக்காங்க"], ["pale இல்ல"]],
  },
  transport_ready: {
    en: [["she knows to call 108 for the ambulance"], ["she does not know the ambulance number"]],
    ta: [["108 ஆம்புலன்ஸ் நம்பர் தெரியும்"], ["ஆம்புலன்ஸ் நம்பர் தெரியாது"]],
    mix: [["ambulance number 108 தெரியும்"], ["ambulance number தெரியாது"]],
  },
  money_saved: {
    en: [["they have saved money for the delivery"], ["no money saved yet for the delivery"]],
    ta: [["பிரசவத்துக்கு பணம் சேர்த்து வச்சிருக்காங்க"], ["பணம் எதுவும் சேர்க்கல"]],
    mix: [["delivery க்கு money save பண்ணிருக்காங்க"], ["money எதுவும் save பண்ணல"]],
  },
  benefit_registered: {
    en: [["she is registered for the maternity benefit scheme"], ["she is not registered for the scheme yet"]],
    ta: [["மகப்பேறு திட்டத்துல பதிவு பண்ணிட்டாங்க"], ["திட்டத்துல இன்னும் பதிவு பண்ணல"]],
    mix: [["scheme ல register பண்ணிட்டாங்க"], ["scheme ல இன்னும் register பண்ணல"]],
  },
};

const CHOICE = {
  td_dose: {
    none: { en: "she has not had any TT injection", ta: "TT ஊசி ஒன்னும் போடல", mix: "TT injection எதுவும் போடல" },
    td1: { en: "she got the first TT injection", ta: "முதல் TT ஊசி போட்டாச்சு", mix: "first TT injection போட்டாச்சு" },
    td2_or_booster: { en: "both TT injections are done", ta: "ரெண்டு TT ஊசியும் போட்டாச்சு", mix: "ரெண்டு TT dose உம் முடிஞ்சது" },
  },
  birth_place_planned: {
    public: { en: "she will deliver at the government hospital", ta: "கவர்மெண்ட் ஆஸ்பத்திரில பிரசவம் பாக்க போறாங்க", mix: "government hospital ல delivery" },
    private: { en: "she plans to deliver in a private hospital", ta: "பிரைவேட் ஆஸ்பத்திரில பிரசவம் பாக்க போறாங்க", mix: "private hospital ல delivery" },
    not_decided: { en: "she has not decided where to deliver", ta: "எங்க பிரசவம்னு இன்னும் முடிவு பண்ணல", mix: "delivery எங்கன்னு இன்னும் decide பண்ணல" },
  },
};

// Number fields: value maker and phrase per language.
const NUM = {
  meals_per_day: {
    make: () => pick([2, 3, 4, 5]),
    en: (n) => `she eats ${n} meals a day`,
    ta: (n) => `ஒரு நாளைக்கு ${TA_NUM[n]} வேளை சாப்பிடுறாங்க`,
    mix: (n) => `daily ${n} times சாப்பாடு`,
  },
  weight_kg: {
    make: () => pick([42, 45.5, 48, 51, 53.5, 56, 60, 63]),
    en: (n) => `her weight is ${n} kg`,
    ta: (n) => `எடை ${n} கிலோ`,
    mix: (n) => `weight ${n} kilo`,
  },
  hb_g_dl: {
    make: () => pick([6.5, 8, 9.5, 10, 10.5, 11, 12]),
    en: (n) => `her Hb is ${n}`,
    ta: (n) => `ஹீமோகுளோபின் ${taDec(n)}`,
    mix: (n) => `Hb ${n} இருக்கு`,
  },
};
const BP = [[110, 70], [120, 80], [130, 85], [140, 90], [150, 100], [100, 60], [160, 110]];
const bpText = { en: (s, d) => `her BP is ${s} by ${d}`, ta: (s, d) => `பிபி ${s} by ${d}`, mix: (s, d) => `BP ${s}/${d}` };

const SECTIONS = {
  A: ["anc_checkup_done", "ifa_daily", "calcium_daily", "td_dose", "meals_per_day", "baby_moving"],
  B: ["bleeding", "headache_vision", "fits", "swelling", "fever", "abdominal_pain", "leaking_water", "breathless", "very_pale"],
  C: ["weight_kg", "bp", "hb_g_dl"],
  E: ["birth_place_planned", "transport_ready", "money_saved", "benefit_registered"],
};
const CHAT = {
  en: ["she is doing fine overall", "her husband was at work during the visit", "she is in her seventh month", "her mother-in-law was also there"],
  ta: ["நல்லா இருக்காங்க", "வீட்டுக்காரர் வேலைக்கு போயிருந்தாரு", "ஏழாவது மாசம் நடக்குது"],
  mix: ["overall நல்லா இருக்காங்க", "seventh month நடக்குது"],
};
const SORRY = { en: pick(["no wait,", "sorry,", "I mean"]), ta: "இல்ல இல்ல,", mix: "sorry," };

/** One clause for a field: returns { text, expected: {key: value}, tags }. */
function clause(key, lang, { correction = false, unknown = false } = {}) {
  if (key === "bp") {
    const [s, d] = pick(BP);
    if (correction) {
      const [s0, d0] = pick(BP.filter((x) => x[0] !== s));
      return { text: `${bpText[lang](s0, d0)}, ${SORRY[lang]} ${bpText[lang](s, d)}`, expected: { bp_systolic: s, bp_diastolic: d }, tags: ["number", "correction"] };
    }
    return { text: bpText[lang](s, d), expected: { bp_systolic: s, bp_diastolic: d }, tags: ["number"] };
  }
  if (NUM[key]) {
    const n = NUM[key].make();
    if (correction) {
      let n0 = NUM[key].make();
      while (n0 === n) n0 = NUM[key].make();
      return { text: `${NUM[key][lang](n0)}, ${SORRY[lang]} ${NUM[key][lang](n)}`, expected: { [key]: n }, tags: ["number", "correction"] };
    }
    return { text: NUM[key][lang](n), expected: { [key]: n }, tags: ["number"] };
  }
  if (CHOICE[key]) {
    const v = pick(Object.keys(CHOICE[key]));
    return { text: CHOICE[key][v][lang], expected: { [key]: v }, tags: ["choice"] };
  }
  const f = YN[key];
  if (unknown && f.unknown) return { text: f.unknown[lang], expected: { [key]: "unknown" }, tags: ["unknown"] };
  const yes = rnd() < 0.5;
  const [yesP, noP] = f[lang];
  if (correction) {
    // Says one thing, then corrects to the other.
    return { text: `${pick(yes ? noP : yesP)}, ${SORRY[lang]} ${pick(yes ? yesP : noP)}`, expected: { [key]: yes ? "yes" : "no" }, tags: ["yes_no", "correction", ...(yes ? [] : ["negation"])] };
  }
  return { text: pick(yes ? yesP : noP), expected: { [key]: yes ? "yes" : "no" }, tags: ["yes_no", ...(yes ? [] : ["negation"])] };
}

const langs = shuffle([...Array(50).fill("en"), ...Array(25).fill("ta"), ...Array(25).fill("mix")]);
const sections = shuffle([...Array(30).fill("A"), ...Array(30).fill("B"), ...Array(20).fill("C"), ...Array(20).fill("E")]);
const items = [];
for (let i = 0; i < 100; i++) {
  const lang = langs[i];
  const section = sections[i];
  const keys = shuffle(SECTIONS[section]).slice(0, 1 + Math.floor(rnd() * Math.min(4, SECTIONS[section].length)));
  const parts = [];
  const expected = {};
  const tags = new Set([lang]);
  const corrAt = rnd() < 0.15 ? Math.floor(rnd() * keys.length) : -1;
  const canUnknown = keys.map((k, j) => (YN[k]?.unknown && j !== corrAt ? j : -1)).filter((j) => j >= 0);
  const unkAt = canUnknown.length && rnd() < 0.5 ? pick(canUnknown) : -1;
  keys.forEach((k, j) => {
    const c = clause(k, lang, { correction: j === corrAt, unknown: j === unkAt });
    parts.push(c.text);
    Object.assign(expected, c.expected);
    c.tags.forEach((t) => tags.add(t));
  });
  if (rnd() < 0.2) {
    parts.splice(Math.floor(rnd() * (parts.length + 1)), 0, pick(CHAT[lang]));
    tags.add("small_talk");
  }
  items.push({ id: `ANC-${String(i + 1).padStart(3, "0")}`, section, lang, tags: [...tags], transcript: parts.join(lang === "en" ? ", " : " "), expected });
}

const out = new URL("./anc_transcripts.json", import.meta.url);
writeFileSync(out, JSON.stringify({ note: "Synthetic ANC transcripts for the FunctionGemma bench. Not real visits. Tamil needs native review.", items }, null, 1) + "\n");
const count = (f) => items.filter(f).length;
console.log(`${items.length} items · en ${count((x) => x.lang === "en")} · ta ${count((x) => x.lang === "ta")} · mix ${count((x) => x.lang === "mix")} · corrections ${count((x) => x.tags.includes("correction"))} · unknown ${count((x) => x.tags.includes("unknown"))} · negation ${count((x) => x.tags.includes("negation"))}`);
