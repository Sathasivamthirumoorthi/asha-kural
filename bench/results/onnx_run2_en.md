# FunctionGemma 270M (onnx_run2_en) vs rules parser, ANC

50 synthetic items (anc_transcripts.json) · model q8 on this laptop's CPU, loaded in 39.9 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 115/133 (86%) | 15 (4 flips) | 3 | 0 of 163 (0%) |
| Rules parser | 133/133 (100%) | 0 (0 flips) | 0 | 0 of 163 (0%) |

FunctionGemma seconds per item: median 7.2, slowest 12.6. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| en | 50 | 86% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| choice | 20 | 82% | 3 | 100% | 0 |
| number | 19 | 90% | 2 | 100% | 0 |
| yes_no | 36 | 83% | 4 | 100% | 0 |
| negation | 26 | 81% | 4 | 100% | 0 |
| correction | 7 | 84% | 2 | 100% | 0 |
| small_talk | 9 | 88% | 2 | 100% | 0 |
| unknown | 6 | 61% | 1 | 100% | 0 |
