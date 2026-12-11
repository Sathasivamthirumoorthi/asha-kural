# Demo laptop checklist (offline Tamil voice + offline AI)

Do this the day before, on Wi-Fi, in the same Chrome profile you will demo with.

## 1. Server with the AI model
- The model is not in git. Copy `frontend/models/asha/functiongemma-anc-ONNX/` (570 MB: config, tokenizer,
  `onnx/model_quantized.onnx` + `_data`, `_data_1`, `_data_2`) into the same place on the demo laptop.
- Run the app locally and open http://127.0.0.1:8000 (not `localhost`, see DEPLOY.md).

## 2. One-time downloads (Home → Offline voice)
- **Offline voice:** Download. A laptop with a GPU picks Whisper turbo (best Tamil).
- **Offline AI card:**
  - **Download Whisper small** (about 250 MB). Turbo cannot translate, so the AI needs small to turn Tamil speech into English.
  - **Download** the AI (570 MB), then tick **Use it in pregnancy visits**.
- **Check:** the card must show **✓ Tamil speech → English… Whisper small** and a **Load again** button
  (not "Download"). If it shows "Download" again later, a file is missing: download again on Wi-Fi.

## 3. Rehearse offline (Wi-Fi off)
- Log in, open a pregnancy visit, **Speak this section** for A, B, C, E in Tamil.
- **What you should see:**
  - Her Tamil words appear in the box.
  - The rules fill instantly.
  - If something was missed, after about 10–20 s an AI answer may appear with **check this**.
- Review → tick "I checked" → Confirm and save → top bar shows **1 waiting**.
- Wi-Fi on → top bar shows **All sent**.

## 4. Fallbacks
- If the AI is slow or missing, nothing breaks: the rules fill the form alone.
- **Online backup:** the live link, https://asha-saathi-1eih.onrender.com (server voice and AI).
- Keep a screen recording of a good offline run.

## Example lines (pregnancy visit, mixed Tamil-English)
- A: "daily 4 times சாப்பாடு, first TT injection போட்டாச்சு, calcium tablet daily போடுறாங்க, baby movement பத்தி தெரியல"
- B: "water leak ஆகுது, heavy headache இருக்கு, fits வந்துச்சு, காய்ச்சல் இல்ல, ரத்தப்போக்கு இல்ல"
- C: "weight 53.5 kilo, BP 140/90, Hb 9.5"
- E: "delivery க்கு money save பண்ணிருக்காங்க, ambulance number 108 தெரியும், government hospital ல delivery"
