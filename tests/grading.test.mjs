import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  gradeObjectiveQuestion,
  markExam,
  parseNumericInput,
  examTotalMarks
} from "../lib/grading.mjs";

const mcq = {
  id: "q1",
  type: "mcq",
  marks: 1,
  options: ["Prior", "Likelihood", "Posterior", "Evidence"],
  answerIndex: 2
};
const numeric = {
  id: "q2",
  type: "numeric",
  marks: 2,
  answer: 8.3,
  tolerance: 0.1,
  unit: "%"
};
const short = {
  id: "q3",
  type: "short",
  marks: 3
};

test("multiple-choice answers are marked exactly", () => {
  assert.equal(gradeObjectiveQuestion(mcq, 2).marksAwarded, 1);
  assert.equal(gradeObjectiveQuestion(mcq, 1).marksAwarded, 0);
  assert.equal(gradeObjectiveQuestion(mcq, 9).marksAwarded, 0);
  assert.equal(gradeObjectiveQuestion(mcq, null).feedback, "No answer submitted.");
});

test("numeric answers tolerate commas, units, unicode minus and rounding tolerance", () => {
  assert.equal(parseNumericInput("1,200 J"), 1200);
  assert.equal(parseNumericInput("−5.5"), -5.5);
  assert.equal(parseNumericInput("8.35%"), 8.35);
  assert.equal(gradeObjectiveQuestion(numeric, "8.35%").marksAwarded, 2);
  assert.equal(gradeObjectiveQuestion(numeric, "8.3").marksAwarded, 2);
  assert.equal(gradeObjectiveQuestion(numeric, "8.6").marksAwarded, 0);
  assert.equal(gradeObjectiveQuestion(numeric, "not a number").marksAwarded, 0);
  assert.equal(gradeObjectiveQuestion(numeric, "").marksAwarded, 0);
});

test("markExam combines objective and rubric-based marks", async () => {
  const exam = { questions: [mcq, numeric, short] };
  let calls = 0;
  const attempt = await markExam(
    exam,
    { q1: 2, q2: "8.3%", q3: "A partial answer" },
    {
      now: new Date("2026-12-23T12:00:00.000Z"),
      timeUsedSeconds: 425,
      shortGrader: async ({ response }) => {
        calls += 1;
        assert.equal(response, "A partial answer");
        return { marksAwarded: 2, feedback: "Good start; one key idea is missing." };
      }
    }
  );
  assert.equal(calls, 1);
  assert.equal(attempt.marksEarned, 5);
  assert.equal(attempt.totalMarks, 6);
  assert.equal(attempt.percentage, 83.3);
  assert.equal(attempt.timeUsedSeconds, 425);
  assert.equal(attempt.answers.find((a) => a.questionId === "q3").feedback, "Good start; one key idea is missing.");
});

test("blank written answers score zero without calling the marker", async () => {
  let called = false;
  const attempt = await markExam(
    { questions: [short] },
    { q3: "   " },
    {
      shortGrader: async () => {
        called = true;
        return { marksAwarded: 3, feedback: "never" };
      }
    }
  );
  assert.equal(called, false);
  assert.equal(attempt.marksEarned, 0);
  assert.equal(attempt.answers[0].feedback, "No answer submitted.");
});

test("the sample exam is internally consistent and asks 14 marks", async () => {
  const seed = JSON.parse(
    await readFile(new URL("../seed/demo-notebook.json", import.meta.url), "utf8")
  );
  const exam = seed.exams[0];
  assert.equal(examTotalMarks(exam.questions), exam.totalMarks);
  assert.equal(exam.totalMarks, 14);
  assert.equal(exam.questions.length, 10);
  const answers = {};
  for (const question of exam.questions) {
    answers[question.id] = question.type === "mcq" ? question.answerIndex : question.answer;
  }
  const attempt = await markExam(
    exam,
    answers,
    { now: new Date("2026-12-23T12:00:00.000Z"), timeUsedSeconds: 120 }
  );
  assert.equal(attempt.marksEarned, 14);
  assert.equal(attempt.answers.every((answer) => answer.correct), true);
});
