# FunctionGemma 270M (run2_mix_guard) vs rules parser, ANC

25 synthetic items (anc_transcripts.json) · outputs from r2_anc.json · prompt "instructed" · cue-word guard on

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 69/77 (90%) | 5 (2 flips) | 3 | 0 of 83 (0%) |
| Rules parser | 77/77 (100%) | 0 (0 flips) | 0 | 0 of 83 (0%) |

FunctionGemma seconds per item: median 0.0, slowest 0.0. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| mix | 25 | 90% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
| number | 7 | 87% | 1 | 100% | 0 |
| choice | 10 | 91% | 0 | 100% | 0 |
| unknown | 6 | 84% | 0 | 100% | 0 |
| yes_no | 20 | 89% | 2 | 100% | 0 |
| small_talk | 6 | 83% | 0 | 100% | 0 |
| negation | 13 | 87% | 2 | 100% | 0 |
| correction | 1 | 100% | 0 | 100% | 0 |
