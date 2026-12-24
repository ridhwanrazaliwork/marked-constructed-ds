import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildStudyPlan, localDateKey } from "../public/study-plan.mjs";
import { createFlashcardDeck, flashcardStats, reviewFlashcard } from "../lib/flashcards.mjs";
import { validateFlashcards } from "../lib/ai.mjs";

test("the study plan is deterministic and turns inputs into a dated schedule", () => {
  const plan = buildStudyPlan({
    today: "2026-12-24",
    examDate: "2026-12-29",
    dailyMinutes: 30,
    sections: ["Prior", "Likelihood", "Posterior"],
    topicStats: [
      { topic: "Prior", percentage: 80 },
      { topic: "Likelihood", percentage: 50 },
      { topic: "Perfect topic", percentage: 100 }
    ],
    flashcards: { cards: [{ dueAt: "2026-12-23T12:00:00.000Z" }] },
    examCount: 2,
    now: new Date("2026-12-24T00:00:00.000Z")
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.examInDays, 5);
  assert.equal(plan.days.length, 6);
  assert.equal(plan.days[0].date, "2026-12-24");
  assert.equal(plan.days[0].relative, "Today");
  assert.equal(plan.days.at(-1).date, "2026-12-29");
  assert.equal(plan.days.at(-1).phase, "EXAM DAY");
  assert.equal(plan.days.at(-1).isExam, true);
  assert.equal(plan.focus, "Likelihood");
  assert.ok(plan.days.slice(0, -1).every((day) => day.totalMinutes === 30));
  assert.match(plan.days[0].sessions[0].title, /Study:/);
  assert.ok(plan.days.some((day) => day.phase === "PRACTICE" && day.sessions[0].title.includes("Likelihood")));
  assert.ok(!plan.days.some((day) => day.sessions.some((session) => session.title.includes("Perfect topic"))));
  assert.equal(plan.dueFlashcards, 1);
});

test("the study plan caps long horizons and reports missing inputs", () => {
  const long = buildStudyPlan({
    today: "2026-12-24",
    examDate: "2027-03-01",
    dailyMinutes: 45,
    sections: ["A section"]
  });
  assert.equal(long.status, "ready");
  assert.equal(long.days.length, 30);
  assert.equal(long.coversAllDays, false);
  assert.equal(buildStudyPlan({ today: "2026-12-24", examDate: null, dailyMinutes: 30 }).status, "needs-exam-date");
  assert.equal(buildStudyPlan({ today: "2026-12-24", examDate: "2026-12-23", dailyMinutes: 30 }).status, "past-exam");
  assert.equal(buildStudyPlan({ today: "2026-12-24", examDate: "2026-12-29", dailyMinutes: 0 }).status, "needs-minutes");
  assert.equal(localDateKey(new Date(2026, 11, 24, 12)), "2026-12-24");
});

test("flashcard review scheduling starts due and spaces later reviews", () => {
  const now = new Date("2026-12-24T02:00:00.000Z");
  const deck = createFlashcardDeck(
    [{ front: "What is a prior?", back: "A probability before evidence.", sourceIds: ["s1"] }],
    { now, model: "test" }
  );
  assert.equal(deck.cards[0].id, "c1");
  assert.equal(deck.cards[0].reps, 0);
  assert.equal(flashcardStats(deck.cards, now).due, 1);

  const firstGot = reviewFlashcard(deck.cards[0], "got", now);
  assert.equal(firstGot.intervalDays, 1);
  assert.equal(firstGot.reps, 1);
  assert.equal(firstGot.dueAt, "2026-12-25T02:00:00.000Z");
  assert.equal(flashcardStats([firstGot], now).due, 0);

  const nextGot = reviewFlashcard(firstGot, "got", new Date("2026-12-25T02:00:00.000Z"));
  assert.equal(nextGot.intervalDays, 3);
  assert.equal(nextGot.reps, 2);
  assert.equal(nextGot.dueAt, "2026-12-28T02:00:00.000Z");

  const again = reviewFlashcard(firstGot, "again", now);
  assert.equal(again.intervalDays, 0);
  assert.equal(again.reps, 0);
  assert.equal(again.lapses, 1);
  assert.equal(again.dueAt, "2026-12-24T02:10:00.000Z");
});

test("flashcard validation enforces standalone cards, uniqueness and citations", async () => {
  const sources = [
    { id: "s1", text: "A prior is a probability before evidence." },
    { id: "s2", text: "A posterior is an updated probability." }
  ];
  const card = (index) => ({
    front: `What does idea ${index} mean in this topic?`,
    back: `Idea ${index} is a source-grounded answer for recall practice.`,
    topic: "Probability",
    sourceIds: ["s1"]
  });
  const raw = { cards: Array.from({ length: 6 }, (_, index) => card(index + 1)) };
  const valid = validateFlashcards(raw, sources);
  assert.equal(valid.length, 6);
  assert.equal(valid[0].front, "What does idea 1 mean in this topic?");

  const duplicate = structuredClone(raw);
  duplicate.cards[1].front = duplicate.cards[0].front;
  assert.throws(() => validateFlashcards(duplicate, sources), /repeats an earlier question/);

  const badCitation = structuredClone(raw);
  badCitation.cards[0].sourceIds = ["s99"];
  assert.throws(() => validateFlashcards(badCitation, sources), /invalid source id/);

  const tooFew = { cards: raw.cards.slice(0, 5) };
  assert.throws(() => validateFlashcards(tooFew, sources), /6–16 cards/);

  const seed = JSON.parse(
    await readFile(new URL("../seed/demo-notebook.json", import.meta.url), "utf8")
  );
  assert.equal(seed.flashcards.cards.length, 10);
  assert.equal(validateFlashcards({ cards: seed.flashcards.cards }, seed.sources).length, 10);
});
