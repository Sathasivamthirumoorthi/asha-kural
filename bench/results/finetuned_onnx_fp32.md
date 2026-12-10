# FunctionGemma 270M (finetuned_onnx_fp32) vs rules parser, ANC

50 synthetic items · model fp32 on this laptop's CPU, loaded in 8.3 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 119/133 (89%) | 9 (1 flips) | 5 | 3 of 163 (2%) |
| Rules parser | 133/133 (100%) | 0 (0 flips) | 0 | 0 of 163 (0%) |

FunctionGemma seconds per item: median 10.0, slowest 15.4. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| en | 50 | 89% | 3 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| choice | 20 | 90% | 0 | 100% | 0 |
| number | 19 | 90% | 0 | 100% | 0 |
| yes_no | 36 | 89% | 1 | 100% | 0 |
| negation | 26 | 88% | 1 | 100% | 0 |
| correction | 7 | 95% | 1 | 100% | 0 |
| small_talk | 9 | 92% | 0 | 100% | 0 |
| unknown | 6 | 67% | 0 | 100% | 0 |
