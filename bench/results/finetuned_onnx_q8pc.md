# FunctionGemma 270M (finetuned_onnx_q8pc) vs rules parser, ANC

50 synthetic items · model q8 on this laptop's CPU, loaded in 12.3 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 0/133 (0%) | 0 (0 flips) | 133 | 0 of 163 (0%) |
| Rules parser | 133/133 (100%) | 0 (0 flips) | 0 | 0 of 163 (0%) |

FunctionGemma seconds per item: median 28.6, slowest 41.7. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| en | 50 | 0% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| choice | 20 | 0% | 0 | 100% | 0 |
| number | 19 | 0% | 0 | 100% | 0 |
| yes_no | 36 | 0% | 0 | 100% | 0 |
| negation | 26 | 0% | 0 | 100% | 0 |
| correction | 7 | 0% | 0 | 100% | 0 |
| small_talk | 9 | 0% | 0 | 100% | 0 |
| unknown | 6 | 0% | 0 | 100% | 0 |
