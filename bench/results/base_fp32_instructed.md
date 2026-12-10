# FunctionGemma 270M (base) vs rules parser, ANC

100 synthetic items · model fp32 on this laptop's CPU · prompt "instructed" · loaded in 11.4 s

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 109/271 (40%) | 121 (50 flips) | 41 | 244 of 339 (72%) |
| Rules parser | 145/271 (54%) | 32 (19 flips) | 94 | 4 of 339 (1%) |

FunctionGemma seconds per item: median 10.2, slowest 18.5. Values dropped as invalid: 15.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| mix | 25 | 51% | 53 | 60% | 3 |
| ta | 25 | 33% | 75 | 62% | 1 |
| en | 50 | 38% | 116 | 46% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| number | 35 | 33% | 4 | 62% | 2 |
| choice | 34 | 46% | 22 | 31% | 11 |
| unknown | 14 | 41% | 5 | 43% | 0 |
| yes_no | 72 | 46% | 50 | 49% | 19 |
| correction | 12 | 24% | 8 | 66% | 4 |
| negation | 48 | 37% | 47 | 53% | 15 |
| small_talk | 20 | 30% | 11 | 56% | 1 |
