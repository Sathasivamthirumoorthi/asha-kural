# FunctionGemma 270M (run2_ta_guard) vs rules parser, ANC

25 synthetic items (anc_transcripts.json) · outputs from r2_anc.json · prompt "instructed" · cue-word guard on

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 46/61 (75%) | 5 (0 flips) | 10 | 0 of 93 (0%) |
| Rules parser | 61/61 (100%) | 0 (0 flips) | 0 | 0 of 93 (0%) |

FunctionGemma seconds per item: median 0.0, slowest 0.0. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| ta | 25 | 75% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| yes_no | 16 | 75% | 0 | 100% | 0 |
| correction | 4 | 86% | 0 | 100% | 0 |
| negation | 9 | 88% | 0 | 100% | 0 |
| choice | 4 | 92% | 0 | 100% | 0 |
| small_talk | 5 | 83% | 0 | 100% | 0 |
| unknown | 2 | 57% | 0 | 100% | 0 |
| number | 9 | 76% | 0 | 100% | 0 |
