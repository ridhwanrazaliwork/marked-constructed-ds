import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SubjectStore } from "../lib/subject-store.mjs";
import {
  buildExamRequest,
  validatePastPaperAnalysis,
  validatePastPaperAnswers
} from "../lib/ai.mjs";

const papers = [
  { id: "p1", name: "2024 paper.pdf" },
  { id: "p2", name: "2025 paper.pdf" }
];
const paperSources = [
  { id: "s1", paperId: "p1", locator: "p.1", text: "Calculate PPV from prevalence, sensitivity and specificity." },
  { id: "s2", paperId: "p2", locator: "p.2", text: "Explain why a sensitive test can have a low PPV." }
];

test("subject store keeps one container per subject name and persists its papers", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "marked-subjects-"));
  try {
    const store = new SubjectStore(dir);
    await store.init();
    const first = await store.ensureSubject("Machine learning");
    const same = await store.ensureSubject("machine learning");
    const other = await store.ensureSubject("Probability");
    assert.equal(first.id, same.id);
    assert.notEqual(other.id, first.id);
    first.pastPapers.push({ id: "paper_1", name: "2024.pdf", blocks: [] });
    first.paperRevision = 2;
    await store.saveSubject(first);
    const saved = JSON.parse(await readFile(path.join(dir, "subjects.json"), "utf8"));
    assert.equal(saved.subjects.length, 2);
    assert.equal(saved.subjects.find((subject) => subject.id === first.id).paperRevision, 2);
    const reopened = new SubjectStore(dir);
    await reopened.init();
    assert.equal((await reopened.getSubject(first.id)).pastPapers[0].name, "2024.pdf");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("past-paper analysis validates focus, citations and the required report shape", () => {
  const good = {
    overview: "Both papers repeatedly ask candidates to calculate positive predictive value and explain its dependence on prevalence.",
    focus: [
      {
        topic: "Positive predictive value",
        priority: "high",
        why: "PPV is calculated from prevalence and test characteristics in both papers.",
        sourceIds: ["s1"]
      }
    ],
    questionFormats: [
      {
        format: "Calculation",
        detail: "Apply the screening figures to find true and false positives before computing PPV.",
        sourceIds: ["s1"]
      }
    ],
    recurringPatterns: [
      {
        pattern: "Low PPV despite high sensitivity",
        detail: "The paper asks candidates to explain the apparent paradox in two sentences.",
        sourceIds: ["s2"]
      }
    ],
    recommendations: [
      "Practise PPV calculations with explicit true- and false-positive counts.",
      "Explain why prevalence changes PPV without changing sensitivity."
    ]
  };
  const checked = validatePastPaperAnalysis(good, paperSources);
  assert.equal(checked.focus[0].priority, "high");
  assert.deepEqual(checked.focus[0].sourceIds, ["s1"]);
  assert.throws(
    () => validatePastPaperAnalysis({ ...good, focus: [{ ...good.focus[0], sourceIds: ["invented"] }] }, paperSources),
    /valid|source/i
  );
  assert.throws(
    () => validatePastPaperAnalysis({ ...good, focus: [] }, paperSources),
    /focus/i
  );
});

test("worked past-paper answers must stay tied to the same paper", () => {
  const good = {
    items: [
      {
        paperId: "p1",
        number: "Q3",
        question: "Calculate the positive predictive value from the given screening table.",
        answer: "PPV is 8.3%.",
        steps: ["True positives = 9.", "All positives = 108.", "9 / 108 = 8.3%."],
        sourceIds: ["s1"]
      }
    ]
  };
  const checked = validatePastPaperAnswers(good, paperSources, ["p1", "p2"]);
  assert.equal(checked[0].paperId, "p1");
  assert.equal(checked[0].steps.length, 3);
  assert.throws(
    () => validatePastPaperAnswers({ items: [{ ...good.items[0], sourceIds: ["s2"] }] }, paperSources, ["p1", "p2"]),
    /another paper/i
  );
  assert.throws(
    () => validatePastPaperAnswers({ items: [{ ...good.items[0], paperId: "p9" }] }, paperSources, ["p1", "p2"]),
    /unknown paper/i
  );
});

test("exam generation can include a past-paper pattern without treating it as a source", () => {
  const source = {
    id: "s1",
    kind: "pdf",
    fileName: "notes.pdf",
    locator: "p.1",
    text: "Sensitivity is the probability of a positive test given disease. Specificity is the probability of a negative test given no disease."
  };
  const request = buildExamRequest({
    title: "Bayes",
    subject: "Probability",
    sources: [source],
    count: 5,
    pattern: {
      focus: [{ topic: "PPV", priority: "high", why: "Tested in both papers." }],
      questionFormats: [{ format: "Calculation", detail: "Compute from a screening table." }],
      recurringPatterns: [{ pattern: "Low PPV", detail: "Explain the paradox." }],
      recommendations: ["Practise calculation.", "Explain prevalence."]
    }
  });
  assert.match(request.instructions, /PAST-PAPER PATTERN/);
  assert.match(request.instructions, /PPV/);
  assert.match(request.instructions, /not rely on the pattern as a fact source/i);
  assert.deepEqual(request.includedIds, ["s1"]);
});

test("long multi-part worked answers pass and oversize fields report their length", () => {
  const longQuestion = "Q1. " + "Explain each part of the question. ".repeat(24).trim();
  assert.ok(longQuestion.length > 700 && longQuestion.length < 2000);
  const longAnswer = "Answer. " + "Step through the working carefully. ".repeat(80).trim();
  assert.ok(longAnswer.length > 1400 && longAnswer.length < 6000);
  const item = {
    paperId: "p1",
    number: "Q1",
    question: longQuestion,
    answer: longAnswer,
    steps: Array.from({ length: 16 }, (_, i) => `Step ${i + 1} of the derivation.`),
    sourceIds: ["s1"]
  };
  const checked = validatePastPaperAnswers({ items: [item] }, paperSources, ["p1", "p2"]);
  assert.equal(checked[0].answer.length, longAnswer.length);
  assert.throws(
    () => validatePastPaperAnswers({ items: [{ ...item, question: "Q".repeat(2100) }] }, paperSources, ["p1", "p2"]),
    /8–2000 characters \(got 2100\)/
  );
  assert.throws(
    () => validatePastPaperAnswers({ items: [{ ...item, answer: "A".repeat(6100) }] }, paperSources, ["p1", "p2"]),
    /8–6000 characters \(got 6100\)/
  );
});
