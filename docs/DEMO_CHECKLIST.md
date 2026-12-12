# Demo laptop checklist (offline Tamil voice + offline AI)

Do this the day before, on Wi-Fi, in the same Chrome profile you will demo with.

## 1. Server with the models
- The models are not in git. Copy into the same places on the demo laptop:
  - `frontend/models/asha/whisper-tamil-small/` (293 MB, Tamil voice: config, tokenizer,
    `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`). Needed for good Tamil.
  - `frontend/models/asha/functiongemma-anc-ONNX/` (570 MB, optional AI: config, tokenizer,
    `onnx/model_quantized.onnx` + `_data`, `_data_1`, `_data_2`).
- Run the app locally and open http://127.0.0.1:8000 (not `localhost`, see DEPLOY.md).

## 2. One-time downloads (Home → Offline voice)
- **Offline voice:** Download. It should say **Tamil Whisper small (IIT Madras)** (best Tamil on every device).
  If it says turbo or small, the Tamil model folder is missing on the server.
- **English voice (only if you will demo in English):** switch the app to English, then on Offline voice tap
  **English voice without internet: download 80 MB**.
- **Offline AI card (optional):** Download the AI (570 MB), then tick **Use it in pregnancy visits**. It only reads
  English (English voice mode or typed English); Tamil speech is filled by the rules. Before the demo the card
  must show **Load again** (not "Download"); if it shows "Download", a file is missing: download again on Wi-Fi.

## 3. Rehearse offline (Wi-Fi off)
- Log in, open a pregnancy visit, **Speak this section** for A, B, C, E in Tamil.
- **What you should see:**
  - Her Tamil words appear in the box.
  - The rules fill instantly.
  - Whisper may mishear a word: she can correct the words in the box before **Fill form**.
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
