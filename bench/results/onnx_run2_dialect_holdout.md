# FunctionGemma 270M (onnx_run2_dialect_holdout) vs rules parser, ANC

15 synthetic items (dialect_holdout.json) · model q8 on this laptop's CPU, loaded in 13.0 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 15/27 (56%) | 2 (1 flips) | 10 | 4 of 76 (5%) |
| Rules parser | 27/27 (100%) | 0 (0 flips) | 0 | 0 of 76 (0%) |

FunctionGemma seconds per item: median 7.0, slowest 8.3. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| kongu | 5 | 63% | 3 | 100% | 0 |
| madurai | 5 | 57% | 0 | 100% | 0 |
| tanglish | 5 | 50% | 1 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
