// Calls /api/extract when online; falls back to rules_parser offline or on timeout (Phase 2).
// AUTO engine switch: ollama -> rules.
export async function extractSection(sectionId, transcript, fields) {
  throw new Error("Phase 2");
}
