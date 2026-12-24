const DAY_MS = 86400000;
const AGAIN_DELAY_MS = 10 * 60000;

/**
 * A new deck starts due immediately. Review state lives on each card, so it
 * survives reloads without an account or a database.
 */
export function createFlashcardDeck(
  cards,
  { now = new Date(), model = null, coverage = null } = {}
) {
  return {
    generatedAt: new Date(now).toISOString(),
    model,
    coverage,
    cards: cards.map((card, index) => ({
      id: `c${index + 1}`,
      front: card.front,
      back: card.back,
      ...(card.hint ? { hint: card.hint } : {}),
      ...(card.topic ? { topic: card.topic } : {}),
      sourceIds: card.sourceIds,
      dueAt: new Date(now).toISOString(),
      intervalDays: 0,
      reps: 0,
      lapses: 0,
      lastReviewedAt: null
    }))
  };
}

/**
 * Lightweight SM-2-style schedule, deliberately simple enough to audit:
 * again = ten minutes; got it = 1 day, then 3 days, then roughly double.
 */
export function reviewFlashcard(card, result, now = new Date()) {
  if (!card || typeof card !== "object") throw new Error("Flashcard not found.");
  if (!["again", "got"].includes(result)) {
    throw new Error("Review result must be 'again' or 'got'.");
  }
  const reviewedAt = new Date(now);
  if (result === "again") {
    return {
      ...card,
      reps: 0,
      intervalDays: 0,
      lapses: (Number(card.lapses) || 0) + 1,
      dueAt: new Date(reviewedAt.getTime() + AGAIN_DELAY_MS).toISOString(),
      lastReviewedAt: reviewedAt.toISOString()
    };
  }
  const previous = Math.max(0, Number(card.intervalDays) || 0);
  const intervalDays =
    previous <= 0 ? 1 : previous === 1 ? 3 : Math.min(90, Math.max(previous + 1, Math.round(previous * 2.2)));
  return {
    ...card,
    reps: Math.max(0, Number(card.reps) || 0) + 1,
    intervalDays,
    lapses: Math.max(0, Number(card.lapses) || 0),
    dueAt: new Date(reviewedAt.getTime() + intervalDays * DAY_MS).toISOString(),
    lastReviewedAt: reviewedAt.toISOString()
  };
}

export function flashcardStats(cards, now = new Date()) {
  const list = Array.isArray(cards) ? cards : [];
  let due = 0;
  let nextDueAt = null;
  for (const card of list) {
    const dueAt = Date.parse(card?.dueAt || "");
    if (!Number.isFinite(dueAt) || dueAt <= now.getTime()) due += 1;
    else if (!nextDueAt || dueAt < Date.parse(nextDueAt)) nextDueAt = new Date(dueAt).toISOString();
  }
  return { total: list.length, due, nextDueAt };
}
