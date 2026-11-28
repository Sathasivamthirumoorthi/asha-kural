"""Transcript -> section values via the LLM, then plain-code checks.

Phase 2 TODO:
- build_schema(section): JSON schema with only that section's non-worker_only keys,
  each {value, snippet}; values nullable.
- prompt: only what was said; null if missing/unclear; never infer, diagnose or recommend;
  self-correction -> last value; return the transcript snippet per value.
- after the call: parse, drop unknown keys, validate, check snippet is in transcript
  (else needs_review).
"""
from .models import ExtractResponse

SYSTEM_PROMPT = (
    "You fill one section of a newborn home-visit form from what a health worker said. "
    "Return JSON with only the given keys. Use null when something was not said or is unclear. "
    "Never guess, infer, diagnose or recommend. If the speaker corrects themself, use the last value. "
    "For each value, copy the exact words from the transcript into its snippet."
)


async def extract(section: str, transcript: str) -> ExtractResponse:
    raise NotImplementedError("Phase 2")
