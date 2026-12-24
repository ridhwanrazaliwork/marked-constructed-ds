const DAY_MS = 86400000;
const MAX_PLAN_DAYS = 30;

function dateFromKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function localDateKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function addDays(value, days) {
  const date = dateFromKey(value);
  if (!date) return value;
  return new Date(date.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  const a = dateFromKey(from);
  const b = dateFromKey(to);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

function dateLabel(value) {
  const date = dateFromKey(value);
  if (!date) return value;
  return new Intl.DateTimeFormat("en-SG", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short"
  }).format(date);
}

function firstSentence(text, max = 160) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const match = clean.match(/^(.+?[.!?])(?:\s|$)/);
  const sentence = match ? match[1] : clean;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

function formatPercentage(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return Number.isInteger(number) ? `${number}%` : `${number.toFixed(1)}%`;
}

function sortedTopics(topicStats) {
  return (Array.isArray(topicStats) ? topicStats : [])
    .filter((item) => item && item.topic && Number.isFinite(Number(item.percentage)))
    .toSorted((a, b) => Number(a.percentage) - Number(b.percentage) || String(a.topic).localeCompare(String(b.topic)));
}

function dueFlashcards(cards, now) {
  return (Array.isArray(cards) ? cards : []).filter((card) => {
    const due = Date.parse(card?.dueAt || "");
    return !Number.isFinite(due) || due <= now.getTime();
  });
}

/**
 * Deterministic revision planner. It uses the notebook's actual exam date,
 * daily minutes, brief sections, previous exam topic marks and flashcard due
 * counts. It never calls the model.
 */
export function buildStudyPlan({
  today = localDateKey(),
  examDate,
  dailyMinutes,
  sections = [],
  topicStats = [],
  flashcards = null,
  examCount = 0,
  openMistakes = 0,
  now = new Date()
} = {}) {
  if (!examDate) {
    return { status: "needs-exam-date", message: "Choose an exam date to build a plan." };
  }
  const totalDays = daysBetween(today, examDate);
  if (totalDays === null) {
    return { status: "needs-exam-date", message: "That exam date is not a valid date." };
  }
  if (totalDays < 0) {
    return { status: "past-exam", message: "That exam date has already passed. Choose a new date." };
  }
  const minutes = Number(dailyMinutes);
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 600) {
    return {
      status: "needs-minutes",
      message: "Set daily study time between 5 and 600 minutes."
    };
  }
  const cards = Array.isArray(flashcards?.cards) ? flashcards.cards : [];
  const due = dueFlashcards(cards, now).length;
  const sectionTitles = (Array.isArray(sections) ? sections : [])
    .map((section) => String(section || "").trim())
    .filter(Boolean);
  const rankedTopics = sortedTopics(topicStats);
  const weak = rankedTopics.filter((item) => Number(item.percentage) < 85);
  const weakPool = weak.slice(0, Math.min(3, weak.length));
  const mixedPool = rankedTopics.slice(0, Math.min(3, rankedTopics.length));
  const dayCount = Math.min(totalDays + 1, MAX_PLAN_DAYS);
  const days = [];

  for (let index = 0; index < dayCount; index += 1) {
    const date = addDays(today, index);
    const daysLeft = daysBetween(date, examDate);
    const isExamDay = daysLeft === 0;
    const phase =
      isExamDay
        ? "EXAM DAY"
        : totalDays <= 2 || daysLeft <= Math.floor(totalDays * 0.2)
          ? "CONSOLIDATE"
          : daysLeft > Math.floor(totalDays * 0.6)
            ? "BUILD"
            : "PRACTICE";
    const section = sectionTitles.length ? sectionTitles[index % sectionTitles.length] : "";
    const weakTopic = weakPool.length ? weakPool[index % weakPool.length] : null;
    const primarySection = section || "your study brief";
    let primary;
    let secondary = null;

    if (isExamDay) {
      primary = {
        kind: "exam",
        title: examCount ? "Take the timed mock exam" : "Build a mock exam",
        detail: examCount
          ? "Exam day: take the exam without notes, with the timer running."
          : "Exam day: generate an exam, take it under timed conditions and review the mark.",
        target: "exams"
      };
    } else if (phase === "BUILD") {
      primary = {
        kind: "learn",
        title: sections.length ? `Study: ${primarySection}` : "Generate your study brief",
        detail: sections.length
          ? "Read this section, then write the main idea from memory before checking it."
          : "Generate the cited brief so you have clear sections to study.",
        target: "brief"
      };
    } else if (phase === "PRACTICE") {
      primary = weakTopic
        ? {
            kind: "practice",
            title: `Practice: ${weakTopic.topic}`,
            detail: `Your score on this topic is ${formatPercentage(weakTopic.percentage)}%. Answer questions, correct missed ideas, then try another question.`,
            target: "exams"
          }
        : mixedPool.length
          ? {
              kind: "practice",
              title: `Mixed practice: ${mixedPool[index % mixedPool.length].topic}`,
              detail: `Your score on this topic is ${formatPercentage(mixedPool[index % mixedPool.length].percentage)}%. Use a mixed question set and correct any mistakes.`,
              target: "exams"
            }
        : {
            kind: "practice",
            title: "Sit a diagnostic mock",
            detail: "Generate a short exam to see which topics need more work.",
            target: "exams"
          };
    } else {
      primary = weakTopic
        ? {
            kind: "review",
            title: `Review missed questions: ${weakTopic.topic}`,
            detail: `Explain the missed idea without notes, then answer a new question on ${weakTopic.topic}.`,
            target: "exams"
          }
        : {
            kind: "review",
            title: "Revisit your last marked exam",
            detail: "Read the feedback on the marks you lost and explain each one in your own words.",
            target: "exams"
          };
    }

    if (!isExamDay && minutes >= 30) {
      if (Number(openMistakes) > 0) {
        const missed = Number(openMistakes);
        secondary = {
          kind: "review",
          title: `Fix ${missed} missed question${missed === 1 ? "" : "s"}`,
          detail: "Open your mistake notes, redo each one without looking, then mark it fixed.",
          target: "mistakes"
        };
      } else if (cards.length) {
        secondary = {
          kind: "flashcards",
          title: index === 0 && due > 0 ? `Flashcards: ${due} due today` : "Review flashcards",
          detail:
            index === 0 && due > 0
              ? "Answer first, then flip the card to check your answer."
              : "Open the due cards; if none are due, browse the deck.",
          target: "cards"
        };
      } else {
        secondary = {
          kind: "recall",
          title: "Recall from memory",
          detail: section
            ? `Without looking, write what you remember about “${firstSentence(section, 64)}”. Then check the brief.`
            : "Without looking, write down three key ideas from the brief, then check them.",
          target: "brief"
        };
      }
    }

    const sessions = [];
    if (isExamDay || minutes < 30 || !secondary) {
      sessions.push({ ...primary, minutes });
    } else {
      const firstMinutes = Math.max(10, Math.round(minutes * 0.6));
      sessions.push({ ...primary, minutes: firstMinutes });
      sessions.push({ ...secondary, minutes: minutes - firstMinutes });
    }

    days.push({
      date,
      label: dateLabel(date),
      relative: index === 0 ? "Today" : isExamDay ? "Exam day" : daysLeft === 1 ? "Tomorrow" : "",
      daysLeft,
      phase,
      isExam: isExamDay,
      sessions,
      totalMinutes: sessions.reduce((sum, session) => sum + session.minutes, 0)
    });
  }

  const focus = weak[0]?.topic || sectionTitles[0] || rankedTopics[0]?.topic || null;
  return {
    status: "ready",
    today,
    examDate,
    examInDays: totalDays,
    dailyMinutes: minutes,
    days,
    focus,
    targetType: weak.length
      ? "weak topic"
      : sectionTitles.length
        ? "brief section"
        : rankedTopics.length
          ? "strong topic"
          : "not enough data",
    coversAllDays: totalDays + 1 <= MAX_PLAN_DAYS,
    shownDays: dayCount,
    flashcardCount: cards.length,
    dueFlashcards: due,
    openMistakes: Number(openMistakes) || 0
  };
}
