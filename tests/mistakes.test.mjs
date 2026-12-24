import test from "node:test";
import assert from "node:assert/strict";
import {
  appendMistakeCards,
  buildMistakeEntries,
  mergeMistakes,
  mistakeCards,
  mistakeStats
} from "../lib/mistakes.mjs";
import { buildStudyPlan } from "../public/study-plan.mjs";

const exam = {
  id: "ex_1",
  number: 2,
  title: "Mock exam 02",
  questions: [
    { id: "q1", type: "mcq", topic: "Bayes", marks: 1, prompt: "Which formula gives the posterior probability?", options: ["A option", "B option", "C option", "D option"], answerIndex: 1, explanation: "Bayes rule divides by the evidence.", sourceIds: ["s1"] },
    { id: "q2", type: "numeric", topic: "PPV", marks: 2, prompt: "Compute the positive predictive value of this test.", answer: 8.3, tolerance: 0.1, unit: "%", explanation: "9 true positives out of 108 positives.", sourceIds: ["s2"] },
    { id: "q3", type: "short", topic: "Prior", marks: 3, prompt: "Explain what a prior distribution represents in a Bayesian model.", modelAnswer: "A prior encodes beliefs before seeing the data.", explanation: "The prior is updated by the likelihood.", sourceIds: ["s1"] }
  ]
};

const attempt = {
  id: "att_1",
  submittedAt: "2026-12-24T03:00:00.000Z",
  answers: [
    { questionId: "q1", response: 2, marksAwarded: 0, maxMarks: 1, correct: false, feedback: "Incorrect — the answer is B." },
    { questionId: "q2", response: 12.5, marksAwarded: 0, maxMarks: 2, correct: false, feedback: "Not quite — the expected value is 8.3%." },
    { questionId: "q3", response: "It is the p-value.", marksAwarded: 1, maxMarks: 3, correct: false, feedback: "Names the data but misses the prior belief." }
  ]
};

test("a marked attempt turns every lost mark into a mistake note", () => {
  const entries = buildMistakeEntries(exam, attempt);
  assert.equal(entries.length, 3);
  const mcq = entries.find((e) => e.questionId === "q1");
  assert.equal(mcq.yourAnswer, "C. C option");
  assert.equal(mcq.correctAnswer, "B. B option");
  assert.equal(mcq.topic, "Bayes");
  assert.equal(mcq.resolvedAt, null);
  const numeric = entries.find((e) => e.questionId === "q2");
  assert.equal(numeric.yourAnswer, "12.5 %");
  assert.match(numeric.correctAnswer, /8\.3 %/);
  const short = entries.find((e) => e.questionId === "q3");
  assert.equal(short.correctAnswer, "A prior encodes beliefs before seeing the data.");
  assert.equal(short.marksAwarded, 1);
  assert.equal(short.marks, 3);
});

test("a fully correct attempt adds no mistake notes", () => {
  const perfect = {
    ...attempt,
    answers: [
      { questionId: "q1", response: 1, marksAwarded: 1, maxMarks: 1, correct: true, feedback: "Correct." },
      { questionId: "q2", response: 8.3, marksAwarded: 2, maxMarks: 2, correct: true, feedback: "Correct." },
      { questionId: "q3", response: "Prior beliefs before data.", marksAwarded: 3, maxMarks: 3, correct: true, feedback: "Good." }
    ]
  };
  assert.deepEqual(buildMistakeEntries(exam, perfect), []);
});

test("mistakes merge without duplicates and report open and fixed counts", () => {
  const entries = buildMistakeEntries(exam, attempt);
  const merged = mergeMistakes([{ ...entries[0], resolvedAt: "2026-12-24T04:00:00.000Z" }], entries);
  assert.equal(merged.length, 3);
  const stats = mistakeStats([...merged.slice(0, 1), { ...merged[1], resolvedAt: "2026-12-24T05:00:00.000Z" }]);
  assert.deepEqual(stats, { total: 2, open: 1, resolved: 1 });
});

test("open mistakes become revision flashcards and append without duplicating", () => {
  const entries = buildMistakeEntries(exam, attempt);
  const cards = mistakeCards(entries, { validSourceIds: ["s1", "s2"] });
  assert.equal(cards.length, 3);
  assert.ok(cards[0].front.length >= 8);
  assert.ok(cards.every((card) => card.back.length <= 520 && card.front.length <= 240));
  const first = appendMistakeCards(null, cards, new Date("2026-12-24T06:00:00.000Z"));
  assert.equal(first.added, 3);
  assert.equal(first.deck.cards.length, 3);
  assert.equal(first.deck.cards[0].id, "c1");
  assert.equal(first.deck.cards[0].dueAt, "2026-12-24T06:00:00.000Z");
  const second = appendMistakeCards(first.deck, cards, new Date("2026-12-24T07:00:00.000Z"));
  assert.equal(second.added, 0);
  assert.equal(second.deck.cards.length, 3);
  const resolvedOnly = mistakeCards([{ ...entries[0], resolvedAt: "2026-12-24T08:00:00.000Z" }]);
  assert.equal(resolvedOnly.length, 0);
});

test("the study plan adds a mistakes review block when questions are open", () => {
  const plan = buildStudyPlan({
    today: "2026-12-24",
    examDate: "2026-12-29",
    dailyMinutes: 40,
    sections: ["Prior", "Likelihood", "Posterior"],
    topicStats: [{ topic: "Prior", percentage: 80 }, { topic: "Likelihood", percentage: 50 }],
    flashcards: { cards: [{ dueAt: "2026-12-23T12:00:00.000Z" }] },
    examCount: 2,
    openMistakes: 3,
    now: new Date("2026-12-24T00:00:00.000Z")
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.openMistakes, 3);
  const session = plan.days[0].sessions.find((item) => item.target === "mistakes");
  assert.ok(session);
  assert.match(session.title, /Fix 3 missed questions/);
  const withoutMistakes = buildStudyPlan({
    today: "2026-12-24",
    examDate: "2026-12-29",
    dailyMinutes: 40,
    sections: ["Prior"],
    flashcards: { cards: [{ dueAt: "2026-12-23T12:00:00.000Z" }] },
    examCount: 2
  });
  assert.ok(!withoutMistakes.days.some((day) => day.sessions.some((item) => item.target === "mistakes")));
});
