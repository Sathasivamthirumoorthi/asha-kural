# FunctionGemma 270M (finetuned_w16b_mix) vs rules parser, ANC

25 synthetic items · model q8 on this laptop's CPU, loaded in 6.8 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 46/77 (60%) | 15 (10 flips) | 16 | 2 of 83 (2%) |
| Rules parser | 77/77 (100%) | 0 (0 flips) | 0 | 0 of 83 (0%) |

FunctionGemma seconds per item: median 7.3, slowest 9.6. Values dropped as invalid: 1.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| mix | 25 | 60% | 2 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| number | 7 | 48% | 3 | 100% | 0 |
| choice | 10 | 53% | 3 | 100% | 0 |
| unknown | 6 | 37% | 2 | 100% | 0 |
| yes_no | 20 | 58% | 10 | 100% | 0 |
| small_talk | 6 | 28% | 4 | 100% | 0 |
| negation | 13 | 50% | 10 | 100% | 0 |
| correction | 1 | 67% | 0 | 100% | 0 |
