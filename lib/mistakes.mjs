/**
 * Mistake notes: every question in a marked mock exam where marks were lost is
 * kept on the notebook as a small revision entry (your answer, the correct
 * answer, feedback, explanation and source citations). Deterministic — no AI.
 */

const ABCD = "ABCD";

function clipText(value, max) {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function responseText(question, response) {
  if (response === null || response === undefined || String(response).trim() === "") {
    return "No answer submitted.";
  }
  if (question.type === "mcq") {
    const index = Number(response);
    if (Number.isInteger(index) && index >= 0 && index < (question.options || []).length) {
      return `${ABCD[index]}. ${question.options[index]}`;
    }
    return String(response);
  }
  if (question.type === "numeric") {
    const unit = question.unit ? ` ${question.unit}` : "";
    return `${String(response).trim()}${unit}`;
  }
  return String(response).trim();
}

export function correctAnswerText(question) {
  if (question.type === "mcq") {
    const index = Number(question.answerIndex);
    const option = (question.options || [])[index] ?? "";
    return `${ABCD[index] ?? "?"}. ${option}`;
  }
  if (question.type === "numeric") {
    const unit = question.unit ? ` ${question.unit}` : "";
    const tolerance = Number(question.tolerance) > 0 ? ` (± ${question.tolerance})` : "";
    return `${question.answer}${unit}${tolerance}`;
  }
  return String(question.modelAnswer || "").trim();
}

export function buildMistakeEntries(exam, attempt) {
  const answerByQuestion = new Map((attempt.answers || []).map((answer) => [answer.questionId, answer]));
  const entries = [];
  for (const question of exam.questions || []) {
    const answer = answerByQuestion.get(question.id);
    if (!answer) continue;
    const maxMarks = Number(answer.maxMarks ?? question.marks) || 0;
    const awarded = Number(answer.marksAwarded) || 0;
    const lost = awarded < maxMarks || answer.correct === false;
    if (!lost) continue;
    entries.push({
      id: `mk_${exam.id}_${question.id}`,
      examId: exam.id,
      examNumber: exam.number || null,
      examTitle: exam.title || "",
      attemptId: attempt.id,
      questionId: question.id,
      topic: String(question.topic || "General").trim() || "General",
      type: question.type,
      prompt: String(question.prompt || "").trim(),
      marks: maxMarks,
      marksAwarded: awarded,
      yourAnswer: responseText(question, answer.response),
      correctAnswer: correctAnswerText(question),
      explanation: String(question.explanation || "").trim(),
      feedback: String(answer.feedback || "").trim(),
      sourceIds: Array.isArray(question.sourceIds) ? [...question.sourceIds] : [],
      createdAt: attempt.submittedAt || new Date().toISOString(),
      resolvedAt: null
    });
  }
  return entries;
}

export function mergeMistakes(existing, entries) {
  const byId = new Map();
  for (const entry of Array.isArray(existing) ? existing : []) {
    if (entry?.id) byId.set(entry.id, entry);
  }
  for (const entry of entries || []) {
    if (!entry?.id) continue;
    byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function mistakeStats(mistakes) {
  const list = Array.isArray(mistakes) ? mistakes : [];
  const open = list.filter((entry) => !entry.resolvedAt).length;
  return { total: list.length, open, resolved: list.length - open };
}

export function openMistakes(mistakes) {
  return (Array.isArray(mistakes) ? mistakes : [])
    .filter((entry) => entry && !entry.resolvedAt)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function mistakeCards(mistakes, { limit = 20, validSourceIds = null } = {}) {
  const allowed = validSourceIds ? new Set(validSourceIds) : null;
  const seen = new Set();
  const cards = [];
  for (const entry of openMistakes(mistakes)) {
    const front = clipText(entry.prompt, 240);
    if (front.length < 8 || seen.has(front)) continue;
    seen.add(front);
    const backParts = [entry.correctAnswer, entry.explanation].filter(Boolean).join(" — ");
    const back = clipText(backParts, 520);
    if (back.length < 8) continue;
    const sourceIds = (entry.sourceIds || []).filter((id) => !allowed || allowed.has(id));
    cards.push({
      front,
      back,
      ...(entry.topic ? { topic: clipText(entry.topic, 60) } : {}),
      hint: "From a marked mock exam",
      sourceIds
    });
    if (cards.length >= limit) break;
  }
  return cards;
}

export function appendMistakeCards(deck, cards, now = new Date()) {
  const existing = Array.isArray(deck?.cards) ? deck.cards : [];
  const existingFronts = new Set(existing.map((card) => clipText(card?.front, 240)));
  let highest = 0;
  for (const card of existing) {
    const match = /^c(\d+)$/.exec(String(card?.id || ""));
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  const added = [];
  for (const card of cards) {
    const key = clipText(card.front, 240);
    if (existingFronts.has(key)) continue;
    existingFronts.add(key);
    highest += 1;
    added.push({
      id: `c${highest}`,
      front: card.front,
      back: card.back,
      ...(card.hint ? { hint: card.hint } : {}),
      ...(card.topic ? { topic: card.topic } : {}),
      sourceIds: card.sourceIds || [],
      dueAt: new Date(now).toISOString(),
      intervalDays: 0,
      reps: 0,
      lapses: 0,
      lastReviewedAt: null
    });
  }
  if (!added.length && existing.length) return { deck, added: 0 };
  return {
    deck: {
      generatedAt: deck?.generatedAt || new Date(now).toISOString(),
      model: deck?.model || null,
      coverage: deck?.coverage || null,
      cards: [...existing, ...added]
    },
    added: added.length
  };
}
