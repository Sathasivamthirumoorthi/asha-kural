# FunctionGemma 270M (finetuned_w16b_ta) vs rules parser, ANC

25 synthetic items · model q8 on this laptop's CPU, loaded in 7.9 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 23/61 (38%) | 8 (6 flips) | 30 | 10 of 93 (11%) |
| Rules parser | 61/61 (100%) | 0 (0 flips) | 0 | 0 of 93 (0%) |

FunctionGemma seconds per item: median 6.1, slowest 9.1. Values dropped as invalid: 1.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| ta | 25 | 38% | 10 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| yes_no | 16 | 38% | 6 | 100% | 0 |
| correction | 4 | 29% | 3 | 100% | 0 |
| negation | 9 | 38% | 6 | 100% | 0 |
| choice | 4 | 46% | 2 | 100% | 0 |
| small_talk | 5 | 25% | 2 | 100% | 0 |
| unknown | 2 | 29% | 0 | 100% | 0 |
| number | 9 | 38% | 0 | 100% | 0 |
