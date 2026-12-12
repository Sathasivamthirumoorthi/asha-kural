# FunctionGemma 270M (run2_dialect_transcripts_guard) vs rules parser, ANC

36 synthetic items (dialect_transcripts.json) · outputs from r2_dialect_transcripts.json · prompt "instructed" · cue-word guard on

| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |
|---|---|---|---|---|
| FunctionGemma | 36/57 (63%) | 14 (4 flips) | 7 | 0 of 189 (0%) |
| Rules parser | 57/57 (100%) | 0 (0 flips) | 0 | 0 of 189 (0%) |

FunctionGemma seconds per item: median 0.0, slowest 0.0. Values dropped as invalid: 0.

## By language

| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |
|---|---|---|---|---|---|
| kongu | 12 | 65% | 0 | 100% | 0 |
| madurai | 12 | 64% | 0 | 100% | 0 |
| tanglish | 12 | 61% | 0 | 100% | 0 |

## By kind of answer

| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |
|---|---|---|---|---|---|
