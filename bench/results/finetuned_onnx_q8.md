# FunctionGemma 270M (finetuned_onnx_q8) vs rules parser, ANC

50 synthetic items · model q8 on this laptop's CPU, loaded in 6.3 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 95/133 (71%) | 14 (7 flips) | 24 | 21 of 163 (13%) |
| Rules parser | 133/133 (100%) | 0 (0 flips) | 0 | 0 of 163 (0%) |

FunctionGemma seconds per item: median 15.2, slowest 27.8. Values dropped as invalid: 4.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| en | 50 | 71% | 21 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| choice | 20 | 70% | 4 | 100% | 0 |
| number | 19 | 72% | 1 | 100% | 0 |
| yes_no | 36 | 70% | 7 | 100% | 0 |
| negation | 26 | 68% | 7 | 100% | 0 |
| correction | 7 | 68% | 5 | 100% | 0 |
| small_talk | 9 | 67% | 2 | 100% | 0 |
| unknown | 6 | 61% | 0 | 100% | 0 |
