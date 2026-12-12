// Training data in Tamil, mixed Tamil-English, Kongu, Madurai and Tanglish (Tamil in Latin letters)
// for fine-tuning FunctionGemma on the ANC form. Same rows as make_train_data.mjs: {section, text, expected},
// same tools/prompt (anc_tools.json). Writes bench/train/anc_train_ta.jsonl.
//
// Built from small phrase banks: field words x predicates (yes / no / don't know) x register, plus
// self-corrections ("இல்ல இல்ல"), Tamil number words, other sections' answers and small talk (must
// be left empty, many with இல்ல in them), and empty calls.
//
// Hold-out: any clause found in a test transcript (anc_transcripts.json, dialect_transcripts.json,
// dialect_holdout.json) is dropped, and so is any row too similar to a test transcript
// (check_holdout.mjs runs the same test on the written file).
//
// Usage: node bench/make_train_data_ta.mjs [--n 2200] [--seed 11]
import { mkdirSync, writeFileSync } from "node:fs";
import { testTranscripts, norm, similar } from "./holdout.mjs";

const args = process.argv.slice(2);
const N = Number(args.includes("--n") ? args[args.indexOf("--n") + 1] : 2200);
let seed = Number(args.includes("--seed") ? args[args.indexOf("--seed") + 1] : 11);
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const shuffle = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const fill = (tpls, n) => tpls.map((t) => t.replaceAll("{N}", n));

// ---------------------------------------------------------------- yes / no / don't know
// Per field and register: nouns {N} for the generic templates, and whole clauses.
// Registers: ta (spoken Tamil, some written forms), mix (Tamil with English words), tl (Tanglish).
// Kongu and Madurai are made from ta by kongu() / madurai() below.
const SYM_YES_TA = ["{N} இருக்கு", "{N} இருக்குது", "{N} இருக்குன்னு சொன்னாங்க", "{N} அதிகமா இருக்கு", "கொஞ்சம் {N} இருக்கு", "{N} உண்டு", "{N} இருக்கிறது", "ரெண்டு நாளா {N} இருக்கு", "நேத்துல இருந்து {N} இருக்கு"];
const SYM_NO_TA = ["{N} இல்லை", "{N} எதுவும் இல்ல", "{N} ஒண்ணும் இல்லை", "{N} இல்லவே இல்ல", "{N} கிடையாது", "{N} இப்போ இல்ல", "{N} இல்லன்னு சொன்னாங்க", "{N} இருக்கான்னு கேட்டேன், இல்லன்னு சொன்னாங்க", "{N} எல்லாம் இல்லை", "{N} சுத்தமா இல்ல", "{N} இல்லைங்க"];
const UNK_TA = ["{N} இருக்கா இல்லையான்னு தெரியல", "{N} பத்தி அவங்களுக்கே தெரியல", "{N} பத்தி சரியா சொல்ல முடியல", "{N} விஷயம் தெரியாது", "{N} பத்தி ஞாபகம் இல்ல", "{N} இருந்துச்சான்னு அவங்களுக்கு நினைவில்லை", "{N} பத்தி உறுதியா தெரியல", "{N} பத்தி தெரியலை"];
const SYM_YES_MIX = ["{N} இருக்கு", "{N} இருக்குன்னு சொன்னாங்க", "{N} அதிகமா இருக்கு", "கொஞ்சம் {N} இருக்கு", "{N} இருக்குது", "{N} yes இருக்கு", "{N} start ஆயிருக்கு"];
const SYM_NO_MIX = ["{N} இல்லை", "{N} எதுவும் இல்ல", "no {N}", "{N} ஒண்ணும் இல்ல", "{N} கிடையாது", "{N} இல்லன்னு சொன்னாங்க", "{N} not there", "{N} illa"];
const UNK_MIX = ["{N} இருக்கான்னு sure ஆ தெரியல", "{N} பத்தி not sure", "{N} இருக்கா இல்லையான்னு தெரியல", "{N} பத்தி அவங்களுக்கு idea இல்ல", "{N} பத்தி ஞாபகம் இல்ல", "{N} பத்தி confirm ஆ சொல்ல முடியல"];
const SYM_YES_TL = ["{N} irukku", "{N} iruku", "{N} irukkunu sonnanga", "konjam {N} irukku", "{N} adhigama irukku", "{N} irukkudhu", "rendu naala {N} irukku"];
const SYM_NO_TL = ["{N} illai", "{N} ilai", "{N} onnum illa", "{N} edhuvum illa", "{N} kidayathu", "{N} illave illa", "{N} illanu sonnanga", "no {N}"];
const UNK_TL = ["{N} irukka illaya nu theriyala", "{N} pathi therila", "{N} pathi avangaluku theriyala", "{N} pathi sariya sollala", "{N} pathi nyabagam illa", "{N} irundhucha nu theriyala"];

const YN = {
  bleeding: {
    ta: { n: ["ரத்தப்போக்கு", "உதிரப்போக்கு", "ரத்தக்கசிவு", "ரத்தம் போறது"], yes: ["ரத்தம் போகுது", "கொஞ்சம் ரத்தம் பட்டுச்சு", "ரத்தம் வருதுன்னு சொன்னாங்க", "ரத்தம் கசியுது"], no: ["ரத்தம் எதுவும் வரல", "ரத்தம் படல", "ரத்தம் போகல"] },
    mix: { n: ["bleeding", "blood போறது", "spotting"], yes: ["blood போகுது", "bleeding ஆகுது", "கொஞ்சம் spotting ஆச்சு"], no: ["bleeding ஆகல", "blood எதுவும் போகல"] },
    tl: { n: ["ratha pokku", "bleeding", "ratham"], yes: ["ratham poguthu", "konjam ratham pattuchu", "bleeding aaguthu"], no: ["ratham edhuvum varala", "bleeding aagala", "ratham pogala"] },
  },
  headache_vision: {
    ta: { n: ["தலைவலி", "கடும் தலைவலி", "கண் மங்கல்", "பார்வை மங்கல்"], yes: ["தலை ரொம்ப வலிக்குது", "கண்ணு சரியா தெரியல", "பார்வை மங்கலா இருக்கு", "தலை வலியோட கண்ணும் மசமசன்னு இருக்கு", "தாங்க முடியாத தலைவலி"], no: ["தலை வலிக்கல", "கண் பார்வை நல்லா இருக்கு, தலைவலி இல்லை", "கண்ணு நல்லா தெரியுது"] },
    mix: { n: ["headache", "blurred vision", "severe headache", "head pain"], yes: ["vision blur ஆ இருக்கு", "தலை ரொம்ப pain ஆ இருக்கு", "eyes blur ஆகுது", "severe headache வருது"], no: ["vision clear ஆ இருக்கு", "headache வரல", "head pain கிடையாது"] },
    tl: { n: ["thalaivali", "thala vali", "headache", "kann mangal"], yes: ["thala romba valikkudhu", "kannu sariya theriyala", "paarvai mangala irukku"], no: ["thala valikala", "kannu nalla theriyudhu"] },
  },
  fits: {
    ta: { n: ["வலிப்பு", "ஜன்னி", "மயக்கம்"], yes: ["மயங்கி விழுந்துட்டாங்க", "வலிப்பு வந்தது", "ஜன்னி வந்துடுச்சு", "ரெண்டு தடவை மயக்கம் போட்டாங்க", "கை கால் இழுத்துச்சு"], no: ["மயக்கம் வரல", "வலிப்பு எதுவும் வரல", "ஜன்னி வரவே இல்லை", "மயங்கி விழல"] },
    mix: { n: ["fits", "seizure", "fainting", "convulsion"], yes: ["fits வந்தது", "faint ஆயிட்டாங்க", "seizure வந்துச்சு", "ஒரு தடவை faint ஆனாங்க"], no: ["fits வரல", "faint ஆகல", "seizure எதுவும் வரல"] },
    tl: { n: ["valippu", "jannie", "mayakkam", "fits"], yes: ["mayangi vizhundhutaanga", "valippu vandhadhu", "fits vanthuchu", "mayakkam pottanga"], no: ["mayakkam varala", "fits varala", "valippu edhuvum varala"] },
  },
  swelling: {
    ta: { n: ["வீக்கம்", "கால் வீக்கம்", "முக வீக்கம்", "கை கால் வீக்கம்"], yes: ["முகம் வீங்கிருக்கு", "கால் ரெண்டும் வீங்கி இருக்கு", "கை முகம் எல்லாம் உப்பி இருக்கு", "உடம்பு வீங்கியிருக்கு"], no: ["எங்கயும் வீங்கல", "முகம் வீங்கல", "கால் வீங்கவே இல்லை"] },
    mix: { n: ["swelling", "leg swelling", "face swelling", "puffiness"], yes: ["face swell ஆயிருக்கு", "legs swell ஆகியிருக்கு", "hands swelling ஆ இருக்கு"], no: ["swelling எங்கயும் இல்ல", "face swell ஆகல"] },
    tl: { n: ["veekkam", "kaal veekam", "swelling", "mugam veekkam"], yes: ["mugam veengirukku", "kaal rendum veengi irukku", "udambu veengirukku"], no: ["enga um veengala", "mugam veengala"] },
  },
  fever: {
    ta: { n: ["காய்ச்சல்", "ஜுரம்", "உடம்பு சூடு", "குளிர் காய்ச்சல்"], yes: ["உடம்பு கொதிக்குது", "ரெண்டு நாளா ஜுரம் அடிக்குது", "காய்ச்சல் வந்திருக்கு", "நாலு நாளா காய்ச்சல் விடல"], no: ["காய்ச்சல் வரல", "ஜுரம் அடிக்கல", "உடம்பு சூடா இல்லை"] },
    mix: { n: ["fever", "temperature", "high fever"], yes: ["fever வந்திருக்கு", "temperature அதிகமா இருக்கு", "fever அடிக்குது", "fever two days ஆ இருக்கு"], no: ["fever வரல", "temperature normal ஆ இருக்கு", "fever கிடையவே கிடையாது"] },
    tl: { n: ["kaichal", "juram", "fever", "kaaychal"], yes: ["udambu kodhikkudhu", "rendu naala juram adikkudhu", "kaichal vandhirukku", "fever adikkudhu"], no: ["kaichal varala", "juram adikala", "fever varala"] },
  },
  abdominal_pain: {
    ta: { n: ["வயிறு வலி", "வயித்து வலி", "அடிவயிறு வலி", "வயிற்று வலி"], yes: ["வயிறு வலிக்குது", "அடிவயிறு ரொம்ப வலிக்குது", "வயித்துல கடுமையான வலி", "வயிறு புடிச்சு இழுக்குது"], no: ["வயிறு வலிக்கல", "வயித்துல வலி எதுவும் இல்ல", "அடிவயிறு வலிக்கவே இல்லை"] },
    mix: { n: ["stomach pain", "abdomen pain", "tummy pain", "lower abdomen pain"], yes: ["stomach ரொம்ப pain ஆ இருக்கு", "வயிறு pain ஆகுது", "stomach pain severe ஆ இருக்கு"], no: ["stomach pain ஒண்ணும் இல்ல", "வயிறு pain இல்ல"] },
    tl: { n: ["vayiru vali", "vayithu vali", "stomach pain", "adi vayiru vali"], yes: ["vayiru valikkudhu", "adi vayiru romba valikkudhu", "stomach romba valikkudhu"], no: ["vayiru valikala", "vayithula vali edhuvum illa"] },
  },
  leaking_water: {
    ta: { n: ["தண்ணி கசிவு", "பனிக்குட நீர் கசிவு", "நீர் வெளியேறுதல்"], yes: ["பனிக்குட நீர் வெளிய வருது", "தண்ணி மாதிரி ஒழுகுது", "கீழ தண்ணி போகுது", "பனிக்குடம் உடைஞ்சிடுச்சு போல"], no: ["தண்ணி எதுவும் கசியல", "தண்ணி போகல", "கீழ தண்ணி ஒழுகல"] },
    mix: { n: ["water leakage", "water leak", "fluid leak"], yes: ["water leaking ஆகுது", "water break ஆயிடுச்சு", "fluid வெளிய வருது"], no: ["water leaking இல்ல", "water break ஆகல", "fluid எதுவும் வரல"] },
    tl: { n: ["thanni kasivu", "water leak", "panikuda neer"], yes: ["thanni maadhiri ozhugudhu", "panikudam udainjiduchu", "water leak aaguthu"], no: ["thanni edhuvum kasiyala", "water leak illa", "thanni pogala"] },
  },
  breathless: {
    ta: { n: ["மூச்சுத் திணறல்", "மூச்சு வாங்குறது", "மூச்சு இறைப்பு"], yes: ["கொஞ்சம் நடந்தாலே மூச்சு இரைக்குது", "மூச்சு விட கஷ்டமா இருக்கு", "வேலை செய்ய முடியாம களைப்பா இருக்கு", "மாடி ஏறுனா மூச்சு வாங்குது"], no: ["மூச்சு நல்லா விடுறாங்க", "மூச்சு வாங்கல", "மூச்சு விட கஷ்டம் இல்லை"] },
    mix: { n: ["breathing problem", "breathlessness", "breathing difficulty", "shortness of breath"], yes: ["breathing கஷ்டமா இருக்கு", "நடந்தா breathless ஆகுது", "ரொம்ப tired ஆ இருக்காங்க, breath வாங்குது"], no: ["breathing normal ஆ இருக்கு", "breathless ஆகல"] },
    tl: { n: ["moochu thinaral", "moochu vaangaradhu", "breathing problem"], yes: ["konjam nadandhaale moochu iraikkudhu", "moochu vida kashtama irukku", "breathing kashtama irukku"], no: ["moochu nalla vidranga", "moochu vaangala"] },
  },
  very_pale: {
    ta: { n: ["வெளுப்பு", "ரத்த சோகை", "வெளிறல்"], yes: ["முகம் வெளுத்து போயிருக்கு", "நாக்கு கண்ணு எல்லாம் வெள்ளையா இருக்கு", "உள்ளங்கை வெளிறி இருக்கு", "ரொம்ப வெளுத்து போயிருக்காங்க"], no: ["முகம் வெளுக்கல", "கண் இமை சிவப்பா நல்லா இருக்கு", "நிறம் நல்லா இருக்கு"] },
    mix: { n: ["paleness", "pale", "anaemia look"], yes: ["face pale ஆ இருக்கு", "ரொம்ப pale ஆ தெரியுறாங்க", "palms pale ஆ இருக்கு"], no: ["pale ஆ இல்ல", "colour normal ஆ இருக்கு"] },
    tl: { n: ["veluppu", "pale", "ratha sogai"], yes: ["mugam veluthu poirukku", "naakku kannu ellam vellaiya irukku", "romba pale aa irukaanga"], no: ["mugam velukala", "pale aa illa"] },
  },
};

// Not symptoms: own clauses only (no generic "இருக்கு / இல்ல" on the noun), plus nouns for "don't know".
Object.assign(YN, {
  anc_checkup_done: {
    ta: { n: ["செக்கப்", "பரிசோதனை", "மாத பரிசோதனை", "ஆஸ்பத்திரி செக்கப்"], yes: ["செக்கப்புக்கு போயிட்டாங்க", "பரிசோதனை பண்ணிட்டாங்க", "ஆஸ்பத்திரில செக் பண்ணிட்டு வந்தாங்க", "VHN கிட்ட செக்கப் பண்ணிக்கிட்டாங்க", "PHC ல பரிசோதனை முடிஞ்சது", "கிராம சுகாதார நாள்ல செக் பண்ணாங்க", "இந்த மாசம் செக்கப் ஆயிடுச்சு"], no: ["செக்கப்புக்கு போகல", "பரிசோதனை பண்ணல", "இந்த மாசம் ஆஸ்பத்திரிக்கு போகவே இல்ல", "செக்கப் இன்னும் பண்ணிக்கல", "பரிசோதனைக்கு போகலை", "செக்கப் போக நேரம் கிடைக்கல"] },
    mix: { n: ["checkup", "ANC checkup", "monthly checkup"], yes: ["checkup முடிஞ்சது", "hospital checkup போனாங்க", "ANC checkup பண்ணிட்டாங்க", "PHC ல checkup ஆச்சு"], no: ["hospital checkup போகல", "ANC checkup பண்ணல", "checkup pending ஆ இருக்கு", "this month checkup போகல"] },
    tl: { n: ["checkup", "parisodhanai"], yes: ["checkup ponaanga", "checkup mudinjiduchu", "hospital la check panni vandhaanga", "parisodhanai pannitaanga"], no: ["checkup pogala", "hospital ku pogave illa", "checkup innum pannala"] },
  },
  ifa_daily: {
    ta: { n: ["இரும்புச்சத்து மாத்திரை", "அயர்ன் மாத்திரை", "சிவப்பு மாத்திரை", "இரும்பு மாத்திரை"], yes: ["{N} டெய்லி போடுறாங்க", "{N} ஒழுங்கா எடுக்குறாங்க", "{N} தவறாம சாப்பிடுறாங்க", "{N} தினமும் ஒண்ணு போடுறாங்க", "ஒவ்வொரு நாளும் {N} சாப்பிடுறாங்க"], no: ["{N} சாப்பிடுறதில்லை", "{N} எடுக்கல", "{N} போடுறதே இல்ல", "{N} நிறுத்திட்டாங்க", "வாந்தி வருதுன்னு {N} சாப்பிடல", "{N} ஒழுங்கா போடுறது இல்ல"], gen: true },
    mix: { n: ["iron tablet", "IFA tablet", "iron pill", "folic acid tablet"], yes: ["{N} daily எடுக்குறாங்க", "{N} regular ஆ சாப்பிடுறாங்க", "{N} every day போடுறாங்க"], no: ["{N} stop பண்ணிட்டாங்க", "{N} சாப்பிடுறதில்ல", "{N} regular ஆ எடுக்கல", "{N} skip பண்ணிடுறாங்க"], gen: true },
    tl: { n: ["iron tablet", "iron maathirai", "sivappu maathirai"], yes: ["{N} dhinamum saapduraanga", "{N} daily podraanga", "{N} thavaraama saapduraanga"], no: ["{N} saapdradhu illa", "{N} edukala", "{N} niruthitaanga"], gen: true },
  },
  calcium_daily: {
    ta: { n: ["கால்சியம் மாத்திரை", "வெள்ளை மாத்திரை", "சுண்ணாம்புச்சத்து மாத்திரை"], yes: ["{N} டெய்லி போடுறாங்க", "{N} ஒழுங்கா எடுக்குறாங்க", "{N} தவறாம சாப்பிடுறாங்க", "ரெண்டு வேளையும் {N} போடுறாங்க"], no: ["{N} சாப்பிடுறதில்லை", "{N} எடுக்கல", "{N} போடுறதே இல்ல", "{N} தீர்ந்து போச்சு, சாப்பிடல"], gen: true },
    mix: { n: ["calcium tablet", "calcium", "calcium pill"], yes: ["{N} daily சாப்பிடுறாங்க", "{N} regular ஆ எடுக்குறாங்க"], no: ["{N} stop பண்ணிட்டாங்க", "{N} எடுக்குறதில்ல", "{N} miss பண்றாங்க"], gen: true },
    tl: { n: ["calcium tablet", "calcium maathirai", "vellai maathirai"], yes: ["{N} dhinamum saapduraanga", "{N} daily edukuraanga"], no: ["{N} saapdala", "{N} edukradhu illa", "{N} theernju pochu"], gen: true },
  },
  baby_moving: {
    ta: { n: ["குழந்தை அசைவு", "பாப்பா அசைவு", "வயித்துல குழந்தை அசையுறது"], yes: ["குழந்தை அசையுது", "பாப்பா உதைக்குது", "வயித்துல குழந்தை நல்லா ஆடுது", "குழந்தை அசைவு நல்லா இருக்கு", "பாப்பா நல்லா அசையுதுன்னு சொன்னாங்க"], no: ["குழந்தை அசையல", "காலையில இருந்து பாப்பா அசையவே இல்லை", "குழந்தை அசைவு இல்லை", "பாப்பா உதைக்கல", "ரெண்டு நாளா குழந்தை அசையல"] },
    mix: { n: ["baby movement", "baby kick", "baby movements"], yes: ["baby kick பண்ணுது", "baby move ஆகுது", "baby movement normal ஆ இருக்கு"], no: ["baby move ஆகல", "baby kick பண்ணல", "baby movement கிடையாது"] },
    tl: { n: ["baby movement", "kuzhandhai asaivu", "papa asaivu"], yes: ["kuzhandhai asaiyudhu", "papa udhaikkudhu", "baby kick pannudhu"], no: ["kuzhandhai asaiyala", "papa asaiyave illa", "baby move aagala"] },
  },
  transport_ready: {
    ta: { n: ["வண்டி ஏற்பாடு", "ஆம்புலன்ஸ் ஏற்பாடு"], yes: ["108 நம்பர் அவங்களுக்கு தெரியும்", "ஆம்புலன்ஸுக்கு கூப்பிட தெரியும்", "வண்டி ஏற்பாடு பண்ணிருக்காங்க", "ஆட்டோ ரெடியா இருக்கு", "102 வண்டிக்கு போன் பண்ண தெரியும்"], no: ["108 நம்பர் அவங்களுக்கு தெரியல", "ஆம்புலன்ஸ் நம்பர் தெரியவே தெரியாது", "வண்டி எதுவும் ஏற்பாடு பண்ணல", "ஆஸ்பத்திரிக்கு எப்படி போறதுன்னு ஏற்பாடு இல்ல"] },
    mix: { n: ["transport", "vehicle arrangement"], yes: ["108 number தெரியும்னு சொன்னாங்க", "vehicle ready ஆ இருக்கு", "transport arrange பண்ணிட்டாங்க"], no: ["108 number அவங்களுக்கு தெரியல", "vehicle arrange பண்ணல", "transport ready இல்ல"] },
    tl: { n: ["vandi", "transport"], yes: ["108 number avangaluku theriyum", "vandi ready aa irukku", "auto arrange pannirukaanga"], no: ["108 number avangaluku theriyadhu", "vandi edhuvum arrange pannala"] },
  },
  money_saved: {
    ta: { n: ["பணம் சேமிப்பு", "காசு சேர்த்தது"], yes: ["பணம் எடுத்து வச்சிருக்காங்க", "காசு சேமிச்சு வச்சிருக்காங்க", "டெலிவரிக்கு பணம் ரெடியா இருக்கு", "கொஞ்சம் பணம் சேர்த்திருக்காங்க"], no: ["காசு எதுவும் சேக்கல", "பணம் இன்னும் ரெடி பண்ணல", "சேமிப்பு எதுவும் இல்ல", "கையில காசு இல்லைன்னு சொன்னாங்க"] },
    mix: { n: ["savings", "money"], yes: ["delivery க்கு cash ready", "money save பண்ணி வச்சிருக்காங்க", "savings இருக்கு"], no: ["savings எதுவும் இல்ல", "money ready பண்ணல", "cash எதுவும் save பண்ணல"] },
    tl: { n: ["panam", "kaasu", "savings"], yes: ["panam eduthu vachirukaanga", "kaasu semichi vachirukaanga", "delivery ku cash ready"], no: ["kaasu edhuvum sekala", "panam innum ready pannala", "savings edhuvum illa"] },
  },
  benefit_registered: {
    ta: { n: ["திட்ட பதிவு", "PMMVY பதிவு"], yes: ["PMMVY ல பதிவு பண்ணியாச்சு", "முத்துலட்சுமி ரெட்டி திட்டத்துல பேர் பதிஞ்சாச்சு", "அரசு திட்டத்துல சேர்ந்துட்டாங்க", "மகப்பேறு உதவித்தொகைக்கு பதிஞ்சிருக்காங்க"], no: ["திட்டத்துல பேர் கொடுக்கல", "PMMVY பதிவு பண்ணல", "எந்த திட்டத்துலயும் சேரல", "உதவித்தொகைக்கு இன்னும் அப்ளை பண்ணல"] },
    mix: { n: ["scheme registration", "PMMVY registration"], yes: ["PMMVY register ஆயிடுச்சு", "scheme ல name register பண்ணியாச்சு", "government scheme ல enroll பண்ணிட்டாங்க"], no: ["scheme register பண்ணல", "PMMVY ல enroll ஆகல", "எந்த scheme லயும் register பண்ணல"] },
    tl: { n: ["scheme registration", "thittam"], yes: ["PMMVY la register pannitaanga", "scheme la peru koduthaachu"], no: ["scheme la peru kodukala", "endha scheme layum serala"] },
  },
});
const SYMPTOM = new Set(["bleeding", "headache_vision", "fits", "swelling", "fever", "abdominal_pain", "leaking_water", "breathless", "very_pale"]);
const BASE = { ta: "ta", mix: "mix", tl: "tl", kongu: "ta", madurai: "ta" };

function ynClause(key, val, reg) {
  const f = YN[key][BASE[reg]];
  const T = BASE[reg] === "ta" ? { y: SYM_YES_TA, n: SYM_NO_TA, u: UNK_TA } : BASE[reg] === "mix" ? { y: SYM_YES_MIX, n: SYM_NO_MIX, u: UNK_MIX } : { y: SYM_YES_TL, n: SYM_NO_TL, u: UNK_TL };
  const noun = pick(f.n);
  let c;
  if (val === "unknown") c = pick(T.u).replaceAll("{N}", noun);
  else {
    const own = val === "yes" ? f.yes : f.no;
    const generic = SYMPTOM.has(key) ? (val === "yes" ? T.y : T.n) : [];
    c = rnd() < (generic.length ? 0.5 : 0) ? pick(generic).replaceAll("{N}", noun) : pick(own).replaceAll("{N}", pick(f.n));
  }
  return dialect(c, reg);
}

// ---------------------------------------------------------------- dialects
const KONGU_SUB = [[/குழந்தை/g, "கொழந்த"], [/தினமும்/g, "தெனமும்"], [/சாப்பிடு/g, "சாப்புடு"], [/பணம்/g, "துட்டு"], [/ஆஸ்பத்திரி/g, "ஆசுபத்திரி"]];
function kongu(c) {
  for (const [a, b] of KONGU_SUB) if (rnd() < 0.6) c = c.replace(a, b);
  if (/இல்லை?$/.test(c)) return c.replace(/இல்லை?$/, pick(["இல்லீங்க", "இல்லிங்க", "இல்லைங்க"]));
  if (/தெரியல$/.test(c)) return c.replace(/தெரியல$/, "தெரியலீங்க");
  if (/ல$/.test(c)) return c + "ீங்க";
  if (/(து|கு)$/.test(c)) return c + "ங்க";
  if (/ங்க$/.test(c)) return c;
  return c + "ங்க";
}
const MADURAI_SUB = [[/வயிறு|வயித்து|வயிற்று/g, () => pick(["வவுறு", "வவுத்து"])], [/தலை/g, "தல"], [/குழந்தை/g, "புள்ள"], [/கண்ணு|கண்/g, "கண்ணு"], [/காய்ச்சல்/g, "காச்சல்"]];
function echo(word) {
  // Tamil echo word: first syllable -> கி (ரத்தம் -> கித்தம்)
  const m = word.match(/^([க-ஹ])([ா-்]?)(.+)$/);
  return m ? `${word} கி${m[3]}` : word;
}
function madurai(c) {
  for (const [a, b] of MADURAI_SUB) if (rnd() < 0.6) c = c.replace(a, b);
  if (rnd() < 0.3) c = c.replace(/^(\S+) (ஒண்ணும்|எதுவும்) இல்ல/, (_, w, x) => `${echo(w)} ${x} இல்ல`);
  if (/ப்பா$/.test(c)) return c;
  if (/இல்லை$/.test(c)) return c.replace(/இல்லை$/, "இல்லப்பா");
  return rnd() < 0.6 && /[லகுதுறா]$/.test(c) ? c + "ப்பா" : c;
}
function dialect(c, reg) {
  if (reg === "kongu") return kongu(c);
  if (reg === "madurai") return madurai(c);
  return c;
}

// ---------------------------------------------------------------- choices
const CHOICE = {
  td_dose: {
    none: { ta: ["TT ஊசி இன்னும் போடல", "தடுப்பூசி எதுவும் போட்டுக்கல", "டிடி ஊசி போடவே இல்ல", "ஜன்னி ஊசி ஒண்ணும் போடல"], mix: ["TT injection இன்னும் போடல", "tetanus injection எதுவும் போட்டுக்கல", "TT dose ஒண்ணும் ஆகல"], tl: ["TT oosi innum podala", "tetanus injection edhuvum podala"] },
    td1: { ta: ["ஒரு TT ஊசி போட்டாங்க", "முதல் தடுப்பூசி போட்டுட்டாங்க", "டிடி ஒண்ணு போட்டிருக்காங்க", "TT ஒண்ணாவது ஊசி முடிஞ்சது", "ஜன்னி ஊசி ஒண்ணு போட்டாச்சு"], mix: ["first dose TT போட்டாங்க", "TT 1 ஆயிடுச்சு", "one TT injection போட்டிருக்காங்க"], tl: ["oru TT oosi pottanga", "first TT injection pottaachu", "TT onnu podirukaanga"] },
    td2_or_booster: { ta: ["ரெண்டாவது TT ஊசியும் போட்டுட்டாங்க", "TT ரெண்டு ஊசியும் முடிஞ்சது", "பூஸ்டர் ஊசி போட்டாங்க", "ரெண்டு தடுப்பூசியும் போட்டாச்சு", "இரண்டாவது டிடி ஊசி போட்டாச்சு"], mix: ["TT second dose முடிஞ்சது", "booster injection போட்டாங்க", "TT 2 doses உம் ஆயிடுச்சு"], tl: ["rendavadhu TT oosi um pottaachu", "booster oosi pottanga", "TT rendum mudinjiduchu"] },
  },
  birth_place_planned: {
    public: { ta: ["அரசு மருத்துவமனையில பிரசவம்", "ஜி.எச் ல டெலிவரி பாக்க போறாங்க", "PHC லயே பிரசவம் பாக்கலாம்னு இருக்காங்க", "அரசாங்க ஆஸ்பத்திரிக்கு போவாங்க பிரசவத்துக்கு"], mix: ["government hospital ல தான் delivery", "GH ல delivery பாக்க plan", "PHC ல delivery பண்ண decide பண்ணிருக்காங்க"], tl: ["govt aaspathiri la prasavam", "GH la delivery paaka poraanga", "PHC la dhaan delivery"] },
    private: { ta: ["தனியார் மருத்துவமனையில பிரசவம்", "பிரைவேட் ஹாஸ்பிட்டல்ல டெலிவரி", "நர்சிங் ஹோம்ல பிரசவம் பாக்க போறாங்க"], mix: ["private hospital ல delivery plan", "nursing home ல delivery பாக்க போறாங்க", "private clinic ல delivery"], tl: ["private hospital la delivery", "nursing home la prasavam paaka poraanga"] },
    not_decided: { ta: ["எங்க டெலிவரின்னு இன்னும் முடிவாகல", "பிரசவம் எங்கன்னு யோசிச்சிட்டு இருக்காங்க", "ஆஸ்பத்திரி இன்னும் முடிவு பண்ணல", "எந்த ஆஸ்பத்திரின்னு இன்னும் தீர்மானிக்கல"], mix: ["delivery hospital இன்னும் fix பண்ணல", "எந்த hospital னு இன்னும் decide ஆகல", "delivery place not decided"], tl: ["enga delivery nu innum mudivu pannala", "endha hospital nu innum decide pannala"] },
  },
};

// ---------------------------------------------------------------- numbers
const U_C = ["", "ஒண்ணு", "ரெண்டு", "மூணு", "நாலு", "அஞ்சு", "ஆறு", "ஏழு", "எட்டு", "ஒம்பது"];
const TEEN_C = ["பத்து", "பதினொண்ணு", "பன்னெண்டு", "பதிமூணு", "பதினாலு", "பதினஞ்சு", "பதினாறு", "பதினேழு", "பதினெட்டு", "பத்தொம்பது"];
const T_C = ["", "", "இருபது", "முப்பது", "நாப்பது", "அம்பது", "அறுபது", "எழுபது", "எம்பது", "தொண்ணூறு"];
const TP_C = ["", "", "இருபத்தி", "முப்பத்தி", "நாப்பத்தி", "அம்பத்தி", "அறுபத்தி", "எழுபத்தி", "எம்பத்தி", "தொண்ணூத்தி"];
const U_F = ["", "ஒன்று", "இரண்டு", "மூன்று", "நான்கு", "ஐந்து", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"];
const TEEN_F = ["பத்து", "பதினொன்று", "பன்னிரண்டு", "பதிமூன்று", "பதினான்கு", "பதினைந்து", "பதினாறு", "பதினேழு", "பதினெட்டு", "பத்தொன்பது"];
const T_F = ["", "", "இருபது", "முப்பது", "நாற்பது", "ஐம்பது", "அறுபது", "எழுபது", "எண்பது", "தொண்ணூறு"];
const TP_F = ["", "", "இருபத்து", "முப்பத்து", "நாற்பத்து", "ஐம்பத்து", "அறுபத்து", "எழுபத்து", "எண்பத்து", "தொண்ணூற்று"];
const U_L = ["", "onnu", "rendu", "moonu", "naalu", "anju", "aaru", "ezhu", "ettu", "ombodhu"];
const TEEN_L = ["pathu", "pathinonnu", "pannendu", "pathimoonu", "pathinaalu", "pathinanju", "pathinaaru", "pathinezhu", "pathinettu", "patthombodhu"];
const T_L = ["", "", "irubadhu", "muppadhu", "naappadhu", "ambadhu", "aruvadhu", "ezhubadhu", "embadhu", "thonnooru"];
const TP_L = ["", "", "irubathi", "muppathi", "naappathi", "ambathi", "aruvathi", "ezhubathi", "embathi", "thonnoothi"];
function words(n, style) {
  const [U, TEEN, T, TP, H, HP, H2] = {
    c: [U_C, TEEN_C, T_C, TP_C, "நூறு", "நூத்தி", "எறநூறு"],
    f: [U_F, TEEN_F, T_F, TP_F, "நூறு", "நூற்று", "இருநூறு"],
    l: [U_L, TEEN_L, T_L, TP_L, "nooru", "noothi", "irunooru"],
  }[style];
  const below100 = (k) => (k < 10 ? U[k] : k < 20 ? TEEN[k - 10] : k % 10 === 0 ? T[k / 10] : `${TP[Math.floor(k / 10)]}${style === "l" ? " " : ""}${U[k % 10]}`);
  if (n === 0) return style === "l" ? "zero" : "பூஜ்யம்";
  if (n < 100) return below100(n);
  if (n === 100) return H;
  if (n < 200) return `${HP} ${below100(n - 100)}`;
  if (n === 200) return H2;
  return `${style === "l" ? "irunoothi" : style === "f" ? "இருநூற்று" : "எறநூத்தி"} ${below100(n - 200)}`;
}
function sayNum(n, reg) {
  // digits half the time; words otherwise (decimals: "x புள்ளி y")
  const style = BASE[reg] === "tl" ? "l" : BASE[reg] === "mix" ? (rnd() < 0.7 ? "c" : "l") : rnd() < 0.75 ? "c" : "f";
  if (rnd() < 0.5) return String(n);
  const [i, d] = String(n).split(".");
  const point = style === "l" ? "point" : pick(["புள்ளி", "பாயிண்ட்"]);
  return d ? `${words(+i, style)} ${point} ${words(+d, style)}` : words(+i, style);
}
const NUMSAY = {
  meals_per_day: {
    make: () => int(1, 6),
    ta: [(w) => `ஒரு நாளைக்கு ${w} தடவை சாப்பிடுறாங்க`, (w) => `${w} வேளை சாப்பாடு சாப்பிடுறாங்க`, (w) => `தினமும் ${w} வாட்டி சாப்பிடுவாங்க`, (w) => `சாப்பாடு ${w} முறை`, (w) => `நாளொன்றுக்கு ${w} முறை உணவு`],
    mix: [(w) => `ஒரு நாளைக்கு ${w} meals`, (w) => `food ${w} தடவை சாப்பிடுறாங்க`, (w) => `${w} times சாப்பிடுறாங்க daily`, (w) => `day க்கு ${w} meals எடுக்குறாங்க`],
    tl: [(w) => `oru naalaiku ${w} thadava saapduraanga`, (w) => `${w} vaati saapadu`, (w) => `dhinamum ${w} murai saapduvaanga`, (w) => `day ku ${w} meals`],
  },
  weight_kg: {
    make: () => (rnd() < 0.8 ? int(36, 90) : int(72, 180) / 2),
    ta: [(w) => `எடை ${w} கிலோ இருக்காங்க`, (w) => `வெயிட் ${w} கிலோ`, (w) => `எடை பாத்தோம் ${w} கிலோ`, (w) => `அவங்க எடை ${w}`, (w) => `உடல் எடை ${w} கிலோகிராம்`],
    mix: [(w) => `weight ${w} kg இருக்கு`, (w) => `weight பாத்தோம், ${w} கிலோ`, (w) => `அவங்க weight ${w}`, (w) => `body weight ${w} kilo`],
    tl: [(w) => `weight ${w} kilo irukku`, (w) => `edai ${w} kilo`, (w) => `avanga weight ${w}`],
  },
  hb_g_dl: {
    make: () => (rnd() < 0.5 ? int(5, 14) : int(50, 140) / 10),
    ta: [(w) => `ஹீமோகுளோபின் ${w} இருக்கு`, (w) => `ரத்தத்துல Hb ${w}`, (w) => `ஹெச்பி அளவு ${w}`, (w) => `ரத்த அளவு ${w} வந்திருக்கு`, (w) => `HB டெஸ்ட்ல ${w}`],
    mix: [(w) => `Hb level ${w} இருக்கு`, (w) => `hemoglobin ${w} வந்திருக்கு`, (w) => `HB test ல ${w}`, (w) => `blood level ${w} தான்`],
    tl: [(w) => `Hb ${w} irukku`, (w) => `hemoglobin ${w} vandhirukku`, (w) => `HB test la ${w}`],
  },
};
const BPSAY = {
  ta: [(s, d) => `பிபி ${s} ${d}`, (s, d) => `பிரஷர் ${s}/${d}`, (s, d) => `ரத்த அழுத்தம் ${s} ${d}`, (s, d) => `பிபி மேல ${s} கீழ ${d}`, (s, d) => `பிபி ${s} க்கு ${d} இருக்கு`],
  mix: [(s, d) => `pressure ${s} by ${d} இருக்கு`, (s, d) => `BP check பண்ணோம், ${s}/${d}`, (s, d) => `blood pressure ${s} over ${d}`, (s, d) => `BP ${s} ${d} வந்திருக்கு`],
  tl: [(s, d) => `BP ${s} ${d} irukku`, (s, d) => `pressure ${s} by ${d}`, (s, d) => `BP mela ${s} keezha ${d}`],
};
const makeBp = () => {
  const s = int(18, 34) * 5;
  return [s, Math.min(int(10, 23) * 5, s - 20)];
};
function numClause(key, reg, correction) {
  const b = BASE[reg];
  if (key === "bp") {
    const [s, d] = makeBp();
    const say = pick(BPSAY[b]);
    const txt = (x, y) => say(sayNum(x, reg), sayNum(y, reg));
    if (correction) {
      let [s0, d0] = makeBp();
      while (s0 === s) [s0, d0] = makeBp();
      return { text: `${txt(s0, d0)}, ${sorry(reg)} ${rnd() < 0.5 ? txt(s, d) : `${sayNum(s, reg)} ${sayNum(d, reg)}`}`, expected: { bp_systolic: s, bp_diastolic: d } };
    }
    return { text: dialect(txt(s, d), reg), expected: { bp_systolic: s, bp_diastolic: d } };
  }
  const spec = NUMSAY[key];
  const n = spec.make();
  const say = pick(spec[b]);
  if (correction) {
    let n0 = spec.make();
    while (n0 === n) n0 = spec.make();
    return { text: `${say(sayNum(n0, reg))}, ${sorry(reg)} ${sayNum(n, reg)}`, expected: { [key]: n } };
  }
  return { text: dialect(say(sayNum(n, reg)), reg), expected: { [key]: n } };
}

// ---------------------------------------------------------------- corrections, small talk
const SORRY = {
  ta: ["இல்ல இல்ல,", "இல்லைங்க,", "தப்பா சொல்லிட்டேன்,", "சாரி,", "மாத்தி சொல்றேன்,", "அது இல்ல,"],
  mix: ["sorry,", "no no,", "இல்ல இல்ல,", "wrong ஆ சொல்லிட்டேன்,", "correct பண்றேன்,"],
  tl: ["illa illa,", "sorry,", "thappa sollitaen,", "illa,"],
};
const sorry = (reg) => {
  if (reg === "kongu") return pick(["இல்லீங்க இல்லீங்க,", "இல்லீங்க,", "தப்பா சொல்லிட்டனுங்க,"]);
  if (reg === "madurai") return pick(["இல்லப்பா,", "இல்ல இல்லப்பா,", "தப்பு,"]);
  return pick(SORRY[BASE[reg]]);
};
const CHAT = {
  ta: ["அவங்க மாமியார் வீட்டுல இருந்தாங்க", "இது முதல் குழந்தை", "எட்டாவது மாசம் ஓடுது", "வீட்டுல எல்லாரும் நல்லா இருக்காங்க", "நான் மதியம் போனேன்", "அவங்க அம்மா வீட்டுக்கு போயிருக்காங்க", "மழை பெஞ்சதால லேட்டா போனேன்", "வீட்டுக்காரர் வீட்டுல இல்ல", "அவங்களுக்கு வேற பிரச்சனை எதுவும் இல்லைன்னு சொன்னாங்க", "டாக்டர் எதுவும் சொல்லல", "அடுத்த வாரம் மறுபடியும் போவேன்", "பெரிய பையன் ஸ்கூலுக்கு போயிருக்கான்", "அவங்க ஆறாவது மாசத்துல இருக்காங்க", "தூக்கம் சரியா வரலன்னு சொன்னாங்க"],
  mix: ["first pregnancy தான்", "husband வேலைக்கு போயிருக்காரு", "sixth month நடக்குது", "visit evening ல போனேன்", "mother in law வீட்டுல இல்ல", "next week again visit பண்றேன்", "அவங்க happy ஆ இருக்காங்க", "phone ல பேசுனேன், அவங்க வீட்டுல இல்ல"],
  tl: ["ellarum nalla irukaanga", "mamiyar veetla irundhaanga", "ettavathu maasam", "husband veetla illa", "first pregnancy dhaan", "naan madhiyam ponen", "adutha vaaram thirumba poven", "thookkam sariya varala nu sonnaanga"],
};
const chat = (reg) => dialect(pick(CHAT[BASE[reg]]), reg);

// ---------------------------------------------------------------- rows
const SECTIONS = {
  A: ["anc_checkup_done", "ifa_daily", "calcium_daily", "td_dose", "meals_per_day", "baby_moving"],
  B: ["bleeding", "headache_vision", "fits", "swelling", "fever", "abdominal_pain", "leaking_water", "breathless", "very_pale"],
  C: ["weight_kg", "bp", "hb_g_dl"],
  E: ["birth_place_planned", "transport_ready", "money_saved", "benefit_registered"],
};
const NUMERIC = new Set(["weight_kg", "bp", "hb_g_dl", "meals_per_day"]);

function clause(key, reg, { correction = false, unknown = false } = {}) {
  if (NUMERIC.has(key)) return numClause(key, reg, correction);
  if (CHOICE[key]) {
    const opts = Object.keys(CHOICE[key]);
    const v = pick(opts);
    const say = (x) => dialect(pick(CHOICE[key][x][BASE[reg]]), reg);
    if (correction) {
      const w = pick(opts.filter((o) => o !== v));
      return { text: `${say(w)}, ${sorry(reg)} ${say(v)}`, expected: { [key]: v } };
    }
    return { text: say(v), expected: { [key]: v } };
  }
  if (unknown) return { text: ynClause(key, "unknown", reg), expected: { [key]: "unknown" } };
  const yes = rnd() < 0.5;
  if (correction) return { text: `${ynClause(key, yes ? "no" : "yes", reg)}, ${sorry(reg)} ${ynClause(key, yes ? "yes" : "no", reg)}`, expected: { [key]: yes ? "yes" : "no" } };
  return { text: ynClause(key, yes ? "yes" : "no", reg), expected: { [key]: yes ? "yes" : "no" } };
}

const tests = testTranscripts();
const inTest = (c) => {
  const n = norm(c);
  return n.length > 4 && tests.some((t) => t.n.includes(n));
};
let droppedClause = 0, droppedRow = 0;
function safeClause(...a) {
  for (let i = 0; i < 20; i++) {
    const c = clause(...a);
    if (!c.text.split(/,\s*/).some(inTest) && !inTest(c.text)) return c;
    droppedClause++;
  }
  return null;
}

const REGS = shuffle(Array.from({ length: N }, (_, i) => {
  const r = i % 20;
  return r < 7 ? "ta" : r < 13 ? "mix" : r < 15 ? "kongu" : r < 17 ? "madurai" : "tl";
}));
const rows = [];
for (const [i, reg] of REGS.entries()) {
  const section = ["A", "B", "C", "E"][i % 4];
  const parts = [];
  const expected = {};
  const empty = rnd() < 0.06;
  if (!empty) {
    const keys = shuffle(SECTIONS[section]).slice(0, int(1, Math.min(5, SECTIONS[section].length)));
    const corrAt = rnd() < 0.2 ? int(0, keys.length - 1) : -1;
    const unkAt = rnd() < 0.22 ? int(0, keys.length - 1) : -1;
    for (const [j, k] of keys.entries()) {
      const c = safeClause(k, reg, { correction: j === corrAt, unknown: j === unkAt && Boolean(YN[k]) && j !== corrAt });
      if (!c) continue;
      parts.push(c.text);
      Object.assign(expected, c.expected);
    }
  }
  // Not for this section: other sections' answers and small talk (must be left empty).
  if (empty || rnd() < 0.3) {
    const other = pick(Object.keys(SECTIONS).filter((s) => s !== section));
    const c = safeClause(pick(SECTIONS[other]), reg);
    if (c) parts.splice(int(0, parts.length), 0, c.text);
  }
  if (empty || rnd() < 0.25) {
    const c = chat(reg);
    if (!inTest(c)) parts.splice(int(0, parts.length), 0, c);
  }
  if (!parts.length) continue;
  const join = BASE[reg] === "tl" ? pick([", ", ". ", " ", ", apram "]) : pick([", ", ". ", " ", ", அப்புறம் ", ", அப்றம் ", " "]);
  let text = parts.join(join);
  if (BASE[reg] === "tl" && rnd() < 0.3) text = text.toLowerCase();
  if (rnd() < 0.4) text += ".";
  if (tests.some((t) => similar(text, t.text))) {
    droppedRow++;
    continue;
  }
  rows.push({ section, text, expected, reg });
}

mkdirSync(new URL("./train/", import.meta.url), { recursive: true });
writeFileSync(new URL("./train/anc_train_ta.jsonl", import.meta.url), rows.map(({ reg, ...r }) => JSON.stringify(r)).join("\n") + "\n");
const by = {};
for (const r of rows) by[r.reg] = (by[r.reg] ?? 0) + 1;
console.log(`${rows.length} rows (${JSON.stringify(by)}) · empty calls ${rows.filter((r) => !Object.keys(r.expected).length).length} · unknown ${rows.filter((r) => Object.values(r.expected).includes("unknown")).length} · dropped: ${droppedClause} clauses, ${droppedRow} rows near a test transcript`);
