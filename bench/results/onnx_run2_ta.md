# FunctionGemma 270M (onnx_run2_ta) vs rules parser, ANC

25 synthetic items (anc_transcripts.json) · model q8 on this laptop's CPU, loaded in 6.3 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 49/61 (80%) | 5 (0 flips) | 7 | 5 of 93 (5%) |
| Rules parser | 61/61 (100%) | 0 (0 flips) | 0 | 0 of 93 (0%) |

FunctionGemma seconds per item: median 7.4, slowest 12.0. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| ta | 25 | 80% | 5 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| yes_no | 16 | 83% | 0 | 100% | 0 |
| correction | 4 | 86% | 0 | 100% | 0 |
| negation | 9 | 88% | 0 | 100% | 0 |
| choice | 4 | 92% | 0 | 100% | 0 |
| small_talk | 5 | 92% | 0 | 100% | 0 |
| unknown | 2 | 71% | 0 | 100% | 0 |
| number | 9 | 76% | 0 | 100% | 0 |
