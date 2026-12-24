import { randomUUID } from "node:crypto";

export const MARKS_BY_TYPE = { mcq: 1, numeric: 2, short: 3 };

export function parseNumericInput(input) {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  let cleaned = String(input ?? "").trim();
  if (!cleaned) return null;
  cleaned = cleaned
    .replaceAll(",", "")
    .replaceAll("−", "-")
    .replaceAll("–", "-")
    .replaceAll("%", "")
    .replace(/\s+/g, " ")
    .trim();
  const match = cleaned.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

/**
 * Grades the deterministic question types. Returns null for a short answer,
 * which needs the source-grounded rubric grader.
 */
export function gradeObjectiveQuestion(question, response) {
  if (question.type === "short") return null;
  const blank = response === null || response === undefined || String(response).trim() === "";
  if (blank) {
    return {
      marksAwarded: 0,
      maxMarks: question.marks,
      correct: false,
      feedback: "No answer submitted."
    };
  }

  if (question.type === "mcq") {
    const selected = Number(response);
    const correct =
      Number.isInteger(selected) &&
      selected >= 0 &&
      selected < question.options.length &&
      selected === question.answerIndex;
    return {
      marksAwarded: correct ? question.marks : 0,
      maxMarks: question.marks,
      correct,
      feedback: correct
        ? "Correct."
        : `Incorrect — the answer is ${String.fromCharCode(65 + question.answerIndex)}.`
    };
  }

  if (question.type === "numeric") {
    const numeric = parseNumericInput(response);
    const correct =
      numeric !== null &&
      Math.abs(numeric - question.answer) <= Number(question.tolerance || 0) + 1e-9;
    return {
      marksAwarded: correct ? question.marks : 0,
      maxMarks: question.marks,
      correct,
      feedback: correct
        ? "Correct."
        : numeric === null
          ? "That is not a number the marker could read."
          : `Not quite — the expected value is ${question.answer}${question.unit ? ` ${question.unit}` : ""}.`
    };
  }

  throw new Error(`Unknown question type: ${question.type}`);
}

/**
 * Marks a whole exam. `shortGrader` has the signature
 * ({question, response}) => Promise<{marksAwarded, feedback}>.
 */
export async function markExam(
  exam,
  responses,
  {
    shortGrader = null,
    now = new Date(),
    timeUsedSeconds = null
  } = {}
) {
  const answerMap = responses && typeof responses === "object" ? responses : {};
  const graded = [];

  for (const question of exam.questions) {
    const response = Object.prototype.hasOwnProperty.call(answerMap, question.id)
      ? answerMap[question.id]
      : null;
    let outcome;

    if (question.type === "short") {
      const isBlank = response === null || response === undefined || String(response).trim() === "";
      if (isBlank) {
        outcome = {
          marksAwarded: 0,
          maxMarks: question.marks,
          correct: false,
          feedback: "No answer submitted."
        };
      } else {
        if (!shortGrader) throw new Error("A short-answer grader is required for this exam.");
        const grade = await shortGrader({ question, response: String(response) });
        const marks = Math.max(0, Math.min(question.marks, Math.round(Number(grade.marksAwarded))));
        outcome = {
          marksAwarded: marks,
          maxMarks: question.marks,
          correct: marks === question.marks,
          feedback: String(grade.feedback || "").trim()
        };
      }
    } else {
      outcome = gradeObjectiveQuestion(question, response);
    }

    graded.push({
      questionId: question.id,
      response: response === undefined ? null : response,
      ...outcome
    });
  }

  const totalMarks = graded.reduce((sum, item) => sum + item.maxMarks, 0);
  const marksEarned = graded.reduce((sum, item) => sum + item.marksAwarded, 0);
  const percentage = totalMarks
    ? Math.round((marksEarned / totalMarks) * 1000) / 10
    : 0;
  return {
    id: `att_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`,
    submittedAt: new Date(now).toISOString(),
    timeUsedSeconds:
      Number.isFinite(Number(timeUsedSeconds)) && Number(timeUsedSeconds) >= 0
        ? Math.round(Number(timeUsedSeconds))
        : null,
    marksEarned,
    totalMarks,
    percentage,
    answers: graded
  };
}

export function examTotalMarks(questions) {
  return questions.reduce((sum, question) => sum + question.marks, 0);
}
