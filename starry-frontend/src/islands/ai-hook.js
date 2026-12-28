/**
 * Pluggable AI extension point for Subject Archipelago.
 * Runs 100% offline with local engines by default; a future host or backend
 * can assign window.__STARRY_ISLANDS_AI__ to enrich judging and coaching.
 */
export function getAIAdapter() {
  if (typeof window !== 'undefined' && window.__STARRY_ISLANDS_AI__) {
    return window.__STARRY_ISLANDS_AI__;
  }
  return null;
}

export async function judgePoemWithAI(payload) {
  const ai = getAIAdapter();
  if (typeof ai?.judgePoem !== 'function') return null;
  try {
    return await ai.judgePoem(payload);
  } catch {
    return null;
  }
}

export async function explainReactionWithAI(payload) {
  const ai = getAIAdapter();
  if (typeof ai?.explainReaction !== 'function') return null;
  try {
    return await ai.explainReaction(payload);
  } catch {
    return null;
  }
}
