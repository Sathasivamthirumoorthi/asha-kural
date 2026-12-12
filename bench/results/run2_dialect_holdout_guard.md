# FunctionGemma 270M (run2_dialect_holdout_guard) vs rules parser, ANC

15 synthetic items (dialect_holdout.json) · outputs from r2_dialect_holdout.json · prompt "instructed" · cue-word guard on

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 15/27 (56%) | 2 (1 flips) | 10 | 0 of 76 (0%) |
| Rules parser | 27/27 (100%) | 0 (0 flips) | 0 | 0 of 76 (0%) |

FunctionGemma seconds per item: median 0.0, slowest 0.0. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| kongu | 5 | 63% | 0 | 100% | 0 |
| madurai | 5 | 57% | 0 | 100% | 0 |
| tanglish | 5 | 50% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
