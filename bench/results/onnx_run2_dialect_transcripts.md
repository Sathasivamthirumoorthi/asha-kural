# FunctionGemma 270M (onnx_run2_dialect_transcripts) vs rules parser, ANC

36 synthetic items (dialect_transcripts.json) · model q8 on this laptop's CPU, loaded in 11.2 s · prompt "instructed"

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 36/57 (63%) | 14 (4 flips) | 7 | 6 of 189 (3%) |
| Rules parser | 57/57 (100%) | 0 (0 flips) | 0 | 0 of 189 (0%) |

FunctionGemma seconds per item: median 6.3, slowest 10.6. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| kongu | 12 | 65% | 0 | 100% | 0 |
| madurai | 12 | 64% | 3 | 100% | 0 |
| tanglish | 12 | 61% | 3 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
