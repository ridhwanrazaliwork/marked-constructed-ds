import http from "node:http";
import path from "node:path";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFParse } from "pdf-parse";
import { NotebookStore, notebookSummary, emptyNotebook, newId, safeNotebookId, PROJECT_ROOT } from "./lib/store.mjs";
import { extractFile, ExtractionError, MAX_FILE_BYTES, ACCEPTED_EXTENSIONS } from "./lib/extraction.mjs";
import { parseMultipart, UploadError } from "./lib/multipart.mjs";
import { markExam, examTotalMarks } from "./lib/grading.mjs";
import { createFlashcardDeck, flashcardStats, reviewFlashcard } from "./lib/flashcards.mjs";
import {
  appendMistakeCards,
  buildMistakeEntries,
  mergeMistakes,
  mistakeCards,
  mistakeStats
} from "./lib/mistakes.mjs";
import { SubjectStore } from "./lib/subject-store.mjs";
import {
  getAiConfig,
  generateBrief,
  generateBriefVisual,
  generateExam,
  generateFlashcards,
  generatePastPaperAnalysis,
  generatePastPaperAnswers,
  gradeShortAnswer,
  AiProviderError
} from "./lib/ai.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, "public");
const KATEX_DIR = path.join(HERE, "node_modules", "katex", "dist");
const MAX_JSON_BYTES = 1024 * 1024;

loadDotEnv(path.join(HERE, ".env"));

const store = new NotebookStore();
const subjectStore = new SubjectStore();
await store.init();
await subjectStore.init();
await store.ensureDemo();
await syncNotebookSubjects();

const port = Number(process.env.PORT) || 4180;
const host = process.env.HOST || "127.0.0.1";
const AI_OFF_MESSAGE =
  "AI is not connected yet. Add AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY and AZURE_OPENAI_DEPLOYMENT to .env, then restart the server.";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8"
};

function loadDotEnv(filePath) {
  if (!existsSync(filePath)) return;
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return;
  }
  for (const originalLine of raw.split(/\r?\n/)) {
    const line = originalLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key] !== undefined) continue;
    let value = rawValue.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  res.end(body);
}

function sendText(res, status, body) {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let tooLarge = false;
    const chunks = [];
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("error", (error) => reject(error));
    req.on("end", () => {
      if (tooLarge) {
        const error = new Error("Request is too large.");
        error.status = 413;
        reject(error);
        return;
      }
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("Request body must be valid JSON.");
        error.status = 400;
        reject(error);
      }
    });
  });
}

async function requireJson(req) {
  if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) {
    const error = new Error("Send application/json.");
    error.status = 415;
    throw error;
  }
  return readJsonBody(req);
}

function clampText(value, max = 80) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function validateExamDate(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : text;
}

function validateDailyMinutes(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 5 || number > 600) return null;
  return Math.round(number);
}

function publicQuestion(question) {
  const base = {
    id: question.id,
    type: question.type,
    topic: question.topic,
    marks: question.marks,
    prompt: question.prompt
  };
  if (question.type === "mcq") return { ...base, options: question.options };
  if (question.type === "numeric") return { ...base, unit: question.unit || "" };
  return base;
}

function publicExam(exam) {
  return {
    id: exam.id,
    number: exam.number,
    title: exam.title,
    createdAt: exam.createdAt,
    durationMinutes: exam.durationMinutes,
    status: exam.status,
    questionCount: exam.questions.length,
    totalMarks: exam.totalMarks,
    coverage: exam.coverage || null,
    questions: exam.questions.map(publicQuestion),
    attempts: (exam.attempts || []).map((attempt) => ({
      id: attempt.id,
      submittedAt: attempt.submittedAt,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage,
      timeUsedSeconds: attempt.timeUsedSeconds
    })),
    latestAttemptId: exam.attempts?.length ? exam.attempts[exam.attempts.length - 1].id : null
  };
}

function examSummary(exam) {
  return {
    id: exam.id,
    number: exam.number,
    title: exam.title,
    createdAt: exam.createdAt,
    durationMinutes: exam.durationMinutes,
    status: exam.status,
    questionCount: exam.questions.length,
    totalMarks: exam.totalMarks,
    attempts: (exam.attempts || []).map((attempt) => ({
      id: attempt.id,
      submittedAt: attempt.submittedAt,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage,
      timeUsedSeconds: attempt.timeUsedSeconds
    }))
  };
}

function sourcesForView(notebook) {
  const imageFileIds = new Set(
    (notebook.files || [])
      .filter((file) => file.kind === "pdf" && file.storedName)
      .map((file) => file.id)
  );
  return (notebook.sources || []).map((source) => ({
    ...source,
    pageImageAvailable: imageFileIds.has(source.fileId)
  }));
}

function topicPerformance(notebook) {
  const stats = new Map();
  for (const exam of notebook.exams || []) {
    const questions = new Map((exam.questions || []).map((question) => [question.id, question]));
    for (const attempt of exam.attempts || []) {
      for (const answer of attempt.answers || []) {
        const question = questions.get(answer.questionId);
        if (!question) continue;
        const topic = String(question.topic || "General").trim() || "General";
        if (!stats.has(topic)) {
          stats.set(topic, {
            topic,
            marksEarned: 0,
            marksPossible: 0,
            answers: 0,
            correctAnswers: 0,
            sourceIds: new Set()
          });
        }
        const entry = stats.get(topic);
        entry.marksEarned += Number(answer.marksAwarded) || 0;
        entry.marksPossible += Number(answer.maxMarks) || Number(question.marks) || 0;
        entry.answers += 1;
        if (answer.correct) entry.correctAnswers += 1;
        for (const sourceId of question.sourceIds || []) entry.sourceIds.add(sourceId);
      }
    }
  }
  return [...stats.values()]
    .map(({ sourceIds, ...entry }) => ({
      ...entry,
      sourceIds: [...sourceIds],
      percentage: entry.marksPossible
        ? Math.round((entry.marksEarned / entry.marksPossible) * 1000) / 10
        : 0
    }))
    .sort(
      (a, b) =>
        a.percentage - b.percentage || String(a.topic).localeCompare(String(b.topic))
    );
}

function notebookView(notebook) {
  return {
    notebook: notebookSummary(notebook),
    files: notebook.files || [],
    sources: sourcesForView(notebook),
    brief: notebook.brief || null,
    exams: (notebook.exams || []).map(examSummary),
    flashcards: notebook.flashcards || null,
    mistakes: notebook.mistakes || [],
    mistakeStats: mistakeStats(notebook.mistakes),
    topicStats: topicPerformance(notebook)
  };
}

async function getNotebookOrThrow(id) {
  const notebook = await store.getNotebook(id);
  if (!notebook) {
    const error = new Error("Notebook not found.");
    error.status = 404;
    throw error;
  }
  return notebook;
}

async function syncNotebookSubjects() {
  for (const notebook of await store.listNotebooks()) {
    let subject = notebook.subjectId ? await subjectStore.getSubject(notebook.subjectId) : null;
    if (!subject) subject = await subjectStore.ensureSubject(notebook.subject || "General");
    if (notebook.subjectId !== subject.id || notebook.subject !== subject.name) {
      notebook.subjectId = subject.id;
      notebook.subject = subject.name;
      await store.saveNotebook(notebook);
    }
  }
}

async function getSubjectOrThrow(id) {
  const subject = await subjectStore.getSubject(id);
  if (!subject) {
    const error = new Error("Subject not found.");
    error.status = 404;
    throw error;
  }
  return subject;
}

function pastPaperSources(subject) {
  return (subject.pastPapers || []).flatMap((paper) =>
    (paper.blocks || []).map((block, index) => ({
      id: `pp_${paper.id}_${index + 1}`,
      paperId: paper.id,
      fileName: paper.name,
      kind: paper.kind,
      locator: block.locator,
      text: block.text,
      charCount: block.text.length
    }))
  );
}

function paperView(paper) {
  return {
    id: paper.id,
    name: paper.name,
    kind: paper.kind,
    bytes: paper.bytes,
    unitCount: paper.unitCount,
    unit: paper.unit,
    blockCount: (paper.blocks || []).length,
    uploadedAt: paper.uploadedAt
  };
}

function subjectSummary(subject, topics) {
  return {
    id: subject.id,
    name: subject.name,
    createdAt: subject.createdAt,
    updatedAt: subject.updatedAt,
    paperRevision: subject.paperRevision || 1,
    topics: topics.map(notebookSummary),
    topicCount: topics.length,
    pastPaperCount: (subject.pastPapers || []).length,
    pastPaperAnalysisReady: Boolean(subject.pastPaperAnalysis),
    pastPaperAnswersReady: Boolean(subject.pastPaperAnswers),
    examCount: (subject.exams || []).length
  };
}

function subjectExamSummary(exam) {
  return {
    ...examSummary(exam),
    topicIds: exam.topicIds || [],
    topicTitles: exam.topicTitles || [],
    usedPattern: Boolean(exam.usedPattern),
    latestAttemptId: exam.attempts?.length ? exam.attempts[exam.attempts.length - 1].id : null
  };
}

async function subjectView(subject) {
  const topics = (await store.listNotebooks()).filter((notebook) => notebook.subjectId === subject.id);
  return {
    subject: subjectSummary(subject, topics),
    pastPapers: (subject.pastPapers || []).map(paperView),
    pastPaperSources: pastPaperSources(subject),
    pastPaperAnalysis: subject.pastPaperAnalysis || null,
    pastPaperAnswers: subject.pastPaperAnswers || null,
    exams: (subject.exams || []).map(subjectExamSummary)
  };
}

async function createNotebookFromUpload(req, res) {
  const { fields, files } = await parseMultipart(req, {
    maxFiles: 5,
    maxFileBytes: MAX_FILE_BYTES
  });
  if (!files.length) {
    throw new UploadError("Choose at least one PDF, slide deck, document or text file.");
  }
  if (files.some((file) => file.truncated)) {
    throw new UploadError("One of the files is too large.", 413);
  }

  const firstTitle = fields.title
    ? clampText(fields.title, 100)
    : clampText(path.basename(files[0].filename, path.extname(files[0].filename)), 100);
  let subject = null;
  if (fields.subjectId) {
    subject = await subjectStore.getSubject(String(fields.subjectId).trim());
    if (!subject) {
      const error = new Error("Subject not found. Choose a subject from the library.");
      error.status = 404;
      throw error;
    }
  }
  if (!subject) subject = await subjectStore.ensureSubject(fields.subject || "General");
  const notebook = emptyNotebook({
    title: firstTitle || "Untitled notebook",
    subject: subject.name,
    subjectId: subject.id,
    examDate: validateExamDate(fields.examDate),
    dailyMinutes: validateDailyMinutes(fields.dailyMinutes)
  });
  notebook.isDemo = false;

  let fileNumber = 0;
  let sourceNumber = 0;
  const pdfOriginals = [];
  for (const file of files) {
    const extraction = await extractFile(file.buffer, file.filename);
    const fileId = `f${++fileNumber}`;
    const charCount = extraction.blocks.reduce((sum, block) => sum + block.text.length, 0);
    const storedName =
      extraction.kind === "pdf"
        ? `${fileId}${path.extname(file.filename).toLowerCase() || ".pdf"}`
        : undefined;
    notebook.files.push({
      id: fileId,
      name: file.filename,
      kind: extraction.kind,
      mimeType: file.mimeType,
      bytes: file.buffer.length,
      sha256: createHash("sha256").update(file.buffer).digest("hex"),
      unitCount: extraction.pageCount,
      unit: extraction.unit,
      charCount,
      ...(storedName ? { storedName } : {})
    });
    if (storedName) pdfOriginals.push({ storedName, buffer: file.buffer });
    for (const block of extraction.blocks) {
      notebook.sources.push({
        id: `s${++sourceNumber}`,
        fileId,
        fileName: file.filename,
        kind: extraction.kind,
        locator: block.locator,
        text: block.text,
        charCount: block.text.length
      });
    }
  }

  if (!notebook.sources.length) {
    throw new UploadError("No readable text was found in the uploaded files.");
  }
  await store.createNotebook(notebook);
  await subjectStore.saveSubject(subject);
  for (const original of pdfOriginals) {
    try {
      await store.saveOriginal(notebook.id, original.storedName, original.buffer);
    } catch (error) {
      console.error("[upload] Could not keep the PDF for page previews:", error?.message || error);
    }
  }
  sendJson(res, 201, { id: notebook.id, notebook: notebookSummary(notebook) });
}

async function handleAppendFiles(req, res, id) {
  const { files } = await parseMultipart(req, {
    maxFiles: 5,
    maxFileBytes: MAX_FILE_BYTES
  });
  if (!files.length) throw new UploadError("Choose at least one file to add.");
  if (files.some((file) => file.truncated)) throw new UploadError("One of the files is too large.", 413);
  const notebook = await getNotebookOrThrow(id);
  notebook.files = notebook.files || [];
  notebook.sources = notebook.sources || [];
  let fileNumber = 0;
  for (const file of notebook.files) {
    const match = /^f(\d+)$/.exec(file.id || "");
    if (match) fileNumber = Math.max(fileNumber, Number(match[1]));
  }
  let sourceNumber = 0;
  for (const source of notebook.sources) {
    const match = /^s(\d+)$/.exec(source.id || "");
    if (match) sourceNumber = Math.max(sourceNumber, Number(match[1]));
  }
  const hashes = new Set(notebook.files.map((file) => file.sha256).filter(Boolean));
  const signatures = new Set(
    notebook.files.map(
      (file) => `${String(file.name || "").toLowerCase()}|${Number(file.bytes) || 0}`
    )
  );
  const added = [];
  const skipped = [];
  const originals = [];
  for (const file of files) {
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    const signature = `${String(file.filename).toLowerCase()}|${file.buffer.length}`;
    if (hashes.has(sha256) || signatures.has(signature)) {
      skipped.push({ name: file.filename, reason: "Same file is already in this topic." });
      continue;
    }
    const extraction = await extractFile(file.buffer, file.filename);
    const fileId = `f${++fileNumber}`;
    const storedName =
      extraction.kind === "pdf"
        ? `${fileId}${path.extname(file.filename).toLowerCase() || ".pdf"}`
        : undefined;
    notebook.files.push({
      id: fileId,
      name: file.filename,
      kind: extraction.kind,
      mimeType: file.mimeType,
      bytes: file.buffer.length,
      sha256,
      unitCount: extraction.pageCount,
      unit: extraction.unit,
      charCount: extraction.blocks.reduce((sum, block) => sum + block.text.length, 0),
      ...(storedName ? { storedName } : {})
    });
    if (storedName) originals.push({ storedName, buffer: file.buffer });
    for (const block of extraction.blocks) {
      notebook.sources.push({
        id: `s${++sourceNumber}`,
        fileId,
        fileName: file.filename,
        kind: extraction.kind,
        locator: block.locator,
        text: block.text,
        charCount: block.text.length
      });
    }
    hashes.add(sha256);
    signatures.add(signature);
    added.push({ id: fileId, name: file.filename, sourcesAdded: extraction.blocks.length });
  }
  if (added.length) {
    notebook.sourceRevision = (notebook.sourceRevision || 1) + 1;
    await store.saveNotebook(notebook);
    for (const original of originals) {
      try {
        await store.saveOriginal(notebook.id, original.storedName, original.buffer);
      } catch (error) {
        console.error("[append] Could not keep the PDF for page previews:", error?.message || error);
      }
    }
  }
  sendJson(res, added.length ? 201 : 200, {
    added,
    skipped,
    sourceRevision: notebook.sourceRevision || 1,
    notebook: notebookSummary(notebook)
  });
}

async function handleLibrary(req, res) {
  const notebooks = await store.listNotebooks();
  const subjects = (await subjectStore.listSubjects())
    .map((subject) =>
      subjectSummary(
        subject,
        notebooks.filter((notebook) => notebook.subjectId === subject.id)
      )
    )
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  sendJson(res, 200, { subjects });
}

async function handleCreateSubject(req, res) {
  const body = await requireJson(req);
  const name = clampText(body.name || "", 80);
  if (!name || name.length < 2) {
    const error = new Error("Give the subject a name of at least 2 characters.");
    error.status = 400;
    throw error;
  }
  const subject = await subjectStore.ensureSubject(name);
  const topics = (await store.listNotebooks()).filter((notebook) => notebook.subjectId === subject.id);
  sendJson(res, 201, { subject: subjectSummary(subject, topics) });
}

async function handleUploadPastPapers(req, res, id) {
  const { files } = await parseMultipart(req, {
    maxFiles: 5,
    maxFileBytes: MAX_FILE_BYTES
  });
  if (!files.length) throw new UploadError("Choose at least one past-paper file.");
  if (files.some((file) => file.truncated)) throw new UploadError("One of the files is too large.", 413);
  const subject = await getSubjectOrThrow(id);
  subject.pastPapers = subject.pastPapers || [];
  const hashes = new Set(subject.pastPapers.map((paper) => paper.sha256).filter(Boolean));
  const added = [];
  const skipped = [];
  for (const file of files) {
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    if (hashes.has(sha256)) {
      skipped.push({ name: file.filename, reason: "This past paper is already in the subject." });
      continue;
    }
    const extraction = await extractFile(file.buffer, file.filename);
    subject.pastPapers.push({
      id: newId("paper"),
      name: file.filename,
      kind: extraction.kind,
      mimeType: file.mimeType,
      bytes: file.buffer.length,
      sha256,
      unitCount: extraction.pageCount,
      unit: extraction.unit,
      uploadedAt: new Date().toISOString(),
      blocks: extraction.blocks.map((block) => ({
        locator: block.locator,
        text: block.text,
        charCount: block.text.length
      }))
    });
    hashes.add(sha256);
    added.push({ name: file.filename });
  }
  if (added.length) {
    subject.paperRevision = (subject.paperRevision || 1) + 1;
    await subjectStore.saveSubject(subject);
  }
  sendJson(res, added.length ? 201 : 200, {
    added,
    skipped,
    pastPapers: subject.pastPapers.map(paperView)
  });
}

function pastPaperPayload(subject) {
  return {
    subjectName: subject.name,
    papers: (subject.pastPapers || []).map((paper) => ({ id: paper.id, name: paper.name })),
    sources: pastPaperSources(subject)
  };
}

async function handleAnalyzePastPapers(req, res, id) {
  const config = ensureAiOrThrow();
  const subject = await getSubjectOrThrow(id);
  const payload = pastPaperPayload(subject);
  if (!payload.sources.length) {
    const error = new Error("Upload at least one past paper first.");
    error.status = 400;
    throw error;
  }
  const generated = await generatePastPaperAnalysis(config, payload);
  subject.pastPaperAnalysis = {
    generatedAt: new Date().toISOString(),
    model: generated.model,
    coverage: {
      truncated: Boolean(generated.truncated),
      includedSourceIds: generated.includedIds || [],
      totalBlockCount: payload.sources.length
    },
    paperRevision: subject.paperRevision || 1,
    data: generated.analysis
  };
  await subjectStore.saveSubject(subject);
  sendJson(res, 200, {
    pastPaperAnalysis: subject.pastPaperAnalysis,
    subject: subjectSummary(subject, (await store.listNotebooks()).filter((notebook) => notebook.subjectId === subject.id))
  });
}

async function handlePastPaperAnswers(req, res, id) {
  const config = ensureAiOrThrow();
  const subject = await getSubjectOrThrow(id);
  const payload = pastPaperPayload(subject);
  if (!payload.sources.length) {
    const error = new Error("Upload at least one past paper first.");
    error.status = 400;
    throw error;
  }
  const generated = await generatePastPaperAnswers(config, payload);
  subject.pastPaperAnswers = {
    generatedAt: new Date().toISOString(),
    model: generated.model,
    coverage: {
      truncated: Boolean(generated.truncated),
      includedSourceIds: generated.includedIds || [],
      totalBlockCount: payload.sources.length
    },
    paperRevision: subject.paperRevision || 1,
    items: generated.items
  };
  await subjectStore.saveSubject(subject);
  sendJson(res, 200, { pastPaperAnswers: subject.pastPaperAnswers });
}

function combineTopicSources(topics) {
  const sources = [];
  let number = 0;
  for (const topic of topics) {
    for (const source of sourcesForView(topic)) {
      sources.push({
        ...source,
        id: `s${++number}`,
        originNotebookId: topic.id,
        originSourceId: source.id,
        topicTitle: topic.title
      });
    }
  }
  return sources;
}

function findSubjectExam(subject, examId) {
  const exam = (subject.exams || []).find((item) => item.id === examId);
  if (!exam) {
    const error = new Error("Subject exam not found.");
    error.status = 404;
    throw error;
  }
  return exam;
}

async function handleCreateSubjectExam(req, res, id) {
  const config = ensureAiOrThrow();
  const subject = await getSubjectOrThrow(id);
  const body = await requireJson(req);
  const topicIds = Array.isArray(body.topicIds)
    ? [...new Set(body.topicIds.map((value) => String(value)))]
    : [];
  if (!topicIds.length) {
    const error = new Error("Choose at least one topic for this subject exam.");
    error.status = 400;
    throw error;
  }
  const topics = (await store.listNotebooks()).filter(
    (notebook) => notebook.subjectId === subject.id && topicIds.includes(notebook.id)
  );
  if (topics.length !== topicIds.length) {
    const error = new Error("One or more selected topics are not in this subject.");
    error.status = 400;
    throw error;
  }
  const count = Number(body.questionCount);
  if (![5, 10, 15].includes(count)) {
    const error = new Error("Choose 5, 10 or 15 questions.");
    error.status = 400;
    throw error;
  }
  const durationMinutes = Number(body.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 240) {
    const error = new Error("Choose an exam duration between 1 and 240 minutes.");
    error.status = 400;
    throw error;
  }
  const sources = combineTopicSources(topics);
  if (!sources.length) {
    const error = new Error("The selected topics have no extracted sources.");
    error.status = 400;
    throw error;
  }
  const usePattern = Boolean(body.usePattern && subject.pastPaperAnalysis?.data);
  const avoidPrompts = (subject.exams || []).flatMap((exam) =>
    (exam.questions || []).map((question) => question.prompt)
  );
  const generated = await generateExam(config, {
    title: subject.name,
    subject: subject.name,
    sources,
    count,
    avoidPrompts,
    pattern: usePattern ? subject.pastPaperAnalysis.data : null
  });
  const included = new Set(generated.includedIds || []);
  const now = new Date().toISOString();
  const exam = {
    id: newId("ex"),
    number: (subject.exams || []).length + 1,
    title: `Subject mock exam ${String((subject.exams || []).length + 1).padStart(2, "0")}`,
    createdAt: now,
    durationMinutes,
    status: "ready",
    questions: generated.questions,
    totalMarks: examTotalMarks(generated.questions),
    model: generated.model,
    topicIds: topics.map((topic) => topic.id),
    topicTitles: topics.map((topic) => topic.title),
    topicSourceRevisions: Object.fromEntries(
      topics.map((topic) => [topic.id, topic.sourceRevision || 1])
    ),
    sources: sources.filter((source) => included.has(source.id)),
    coverage: {
      truncated: Boolean(generated.truncated),
      includedSourceIds: generated.includedIds || [],
      totalSourceCount: sources.length
    },
    usedPattern: usePattern,
    attempts: []
  };
  subject.exams = subject.exams || [];
  subject.exams.push(exam);
  await subjectStore.saveSubject(subject);
  sendJson(res, 201, { examId: exam.id, exam: publicExam(exam) });
}

function subjectResultPayload(subject, exam, attempt) {
  const answerByQuestion = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
  return {
    containerKind: "subject",
    subject: { id: subject.id, name: subject.name },
    notebook: { id: subject.id, title: subject.name, subject: subject.name },
    exam: {
      id: exam.id,
      number: exam.number,
      title: exam.title,
      createdAt: exam.createdAt,
      durationMinutes: exam.durationMinutes,
      totalMarks: exam.totalMarks,
      coverage: exam.coverage || null,
      topicIds: exam.topicIds || topicIdsForExam(subject, exam),
      topicTitles: exam.topicTitles || [],
      usedPattern: Boolean(exam.usedPattern)
    },
    attempt: {
      id: attempt.id,
      submittedAt: attempt.submittedAt,
      timeUsedSeconds: attempt.timeUsedSeconds,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage
    },
    questions: exam.questions.map((question) => {
      const answer = answerByQuestion.get(question.id);
      return {
        ...question,
        response: answer?.response ?? null,
        marksAwarded: answer?.marksAwarded ?? 0,
        maxMarks: answer?.maxMarks ?? question.marks,
        feedback: answer?.feedback || "",
        correct: Boolean(answer?.correct)
      };
    }),
    sources: exam.sources || []
  };
}

function topicIdsForExam(subject, exam) {
  return exam.topicIds || [];
}

async function handleGetSubjectExam(req, res, id, examId) {
  const subject = await getSubjectOrThrow(id);
  const exam = findSubjectExam(subject, examId);
  sendJson(res, 200, {
    subject: { id: subject.id, name: subject.name, title: subject.name },
    exam: {
      ...publicExam(exam),
      topicIds: exam.topicIds || [],
      topicTitles: exam.topicTitles || [],
      usedPattern: Boolean(exam.usedPattern)
    }
  });
}

async function handleGradeSubjectExam(req, res, id, examId) {
  const subject = await getSubjectOrThrow(id);
  const exam = findSubjectExam(subject, examId);
  if (exam.status === "completed" && exam.attempts?.length) {
    sendJson(res, 409, {
      error: "This subject exam has already been marked.",
      attemptId: exam.attempts[exam.attempts.length - 1].id
    });
    return;
  }
  const body = await requireJson(req);
  if (!body.answers || typeof body.answers !== "object" || Array.isArray(body.answers)) {
    const error = new Error("The exam responses were missing.");
    error.status = 400;
    throw error;
  }
  const config = getAiConfig();
  const hasShort = exam.questions.some((question) => question.type === "short");
  if (hasShort && !config.enabled) {
    throw new AiProviderError(
      "This exam has written answers that need the AI marker. Connect Azure in .env and try again.",
      503
    );
  }
  let attempt;
  try {
    attempt = await markExam(exam, body.answers, {
      timeUsedSeconds: body.timeUsedSeconds,
      shortGrader: hasShort
        ? ({ question, response }) =>
            gradeShortAnswer(config, { question, sources: exam.sources || [], response })
        : null
    });
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    console.error("[subject-grading] Could not mark subject exam:", error?.message || error);
    throw error;
  }
  exam.attempts = exam.attempts || [];
  exam.attempts.push(attempt);
  exam.status = "completed";
  exam.completedAt = attempt.submittedAt;
  await subjectStore.saveSubject(subject);
  sendJson(res, 200, {
    attemptId: attempt.id,
    attempt: {
      id: attempt.id,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage
    }
  });
}

async function handleGetSubjectResult(req, res, id, examId, attemptId) {
  const subject = await getSubjectOrThrow(id);
  const exam = findSubjectExam(subject, examId);
  const attempt = (exam.attempts || []).find((item) => item.id === attemptId);
  if (!attempt) {
    const error = new Error("Result not found.");
    error.status = 404;
    throw error;
  }
  sendJson(res, 200, subjectResultPayload(subject, exam, attempt));
}

function ensureAiOrThrow() {
  const config = getAiConfig();
  if (!config.enabled) throw new AiProviderError(AI_OFF_MESSAGE, 503);
  return config;
}

async function handleCreateBrief(req, res, id) {
  const config = ensureAiOrThrow();
  const notebook = await getNotebookOrThrow(id);
  if (!notebook.sources?.length) {
    const error = new Error("This notebook has no extracted sources.");
    error.status = 400;
    throw error;
  }
  const generated = await generateBrief(config, {
    title: notebook.title,
    subject: notebook.subject,
    sources: notebook.sources
  });
  notebook.brief = {
    ...generated.brief,
    generatedAt: new Date().toISOString(),
    model: generated.model,
    sourceRevision: notebook.sourceRevision || 1,
    coverage: {
      truncated: Boolean(generated.truncated),
      includedSourceIds: generated.includedIds || [],
      totalSourceCount: notebook.sources.length
    },
    visualMeta: generated.visualMeta || null
  };
  await store.saveNotebook(notebook);
  sendJson(res, 200, { brief: notebook.brief });
}

async function handleGenerateBriefVisual(req, res, id) {
  const config = ensureAiOrThrow();
  const notebook = await getNotebookOrThrow(id);
  if (!notebook.brief) {
    const error = new Error("Generate a study brief before choosing its visual note.");
    error.status = 400;
    throw error;
  }
  const body = await requireJson(req);
  const kind = String(body.kind || "auto").trim().toLowerCase();
  if (!["auto", "flow", "compare", "plot"].includes(kind)) {
    const error = new Error("Choose auto, flow, compare or plot. Interactive 3D stays automatic.");
    error.status = 400;
    throw error;
  }
  const included = new Set(notebook.brief.coverage?.includedSourceIds || []);
  const sources =
    notebook.brief.coverage?.truncated && included.size
      ? notebook.sources.filter((source) => included.has(source.id))
      : notebook.sources;
  if (!sources.length) {
    const error = new Error("This topic has no extracted sources to build a visual from.");
    error.status = 400;
    throw error;
  }
  const generated = await generateBriefVisual(config, {
    title: notebook.title,
    subject: notebook.subject,
    brief: notebook.brief,
    sources,
    kind
  });
  notebook.brief.diagram = generated.diagram;
  notebook.brief.visualMeta = {
    ...generated.visualMeta,
    requestedKind: kind === "auto" ? null : kind,
    manual: kind !== "auto"
  };
  await store.saveNotebook(notebook);
  sendJson(res, 200, { brief: notebook.brief });
}

async function handleUpdatePlan(req, res, id) {
  const notebook = await getNotebookOrThrow(id);
  const body = await requireJson(req);
  const examDate = validateExamDate(body.examDate);
  const dailyMinutes = validateDailyMinutes(body.dailyMinutes);
  if (!examDate) {
    const error = new Error("Choose a valid exam date.");
    error.status = 400;
    throw error;
  }
  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");
  if (examDate < today) {
    const error = new Error("Choose an exam date today or later.");
    error.status = 400;
    throw error;
  }
  if (!dailyMinutes) {
    const error = new Error("Choose daily study time between 5 and 600 minutes.");
    error.status = 400;
    throw error;
  }
  notebook.examDate = examDate;
  notebook.dailyMinutes = dailyMinutes;
  await store.saveNotebook(notebook);
  sendJson(res, 200, {
    examDate: notebook.examDate,
    dailyMinutes: notebook.dailyMinutes,
    notebook: notebookSummary(notebook)
  });
}

async function handleCreateFlashcards(req, res, id) {
  const config = ensureAiOrThrow();
  const notebook = await getNotebookOrThrow(id);
  if (!notebook.sources?.length) {
    const error = new Error("This notebook has no extracted sources.");
    error.status = 400;
    throw error;
  }
  const generated = await generateFlashcards(config, {
    title: notebook.title,
    subject: notebook.subject,
    sources: notebook.sources
  });
  const coverage = {
    truncated: Boolean(generated.truncated),
    includedSourceIds: generated.includedIds || [],
    totalSourceCount: notebook.sources.length
  };
  notebook.flashcards = createFlashcardDeck(generated.cards, {
    now: new Date(),
    model: generated.model,
    coverage
  });
  notebook.flashcards.sourceRevision = notebook.sourceRevision || 1;
  await store.saveNotebook(notebook);
  sendJson(res, 201, { flashcards: notebook.flashcards, coverage });
}

async function handleReviewFlashcard(req, res, id, cardId) {
  const notebook = await getNotebookOrThrow(id);
  const cards = notebook.flashcards?.cards;
  if (!Array.isArray(cards) || !cards.length) {
    const error = new Error("This notebook has no flashcard deck.");
    error.status = 404;
    throw error;
  }
  const index = cards.findIndex((card) => card.id === cardId);
  if (index < 0) {
    const error = new Error("Flashcard not found.");
    error.status = 404;
    throw error;
  }
  const body = await requireJson(req);
  let reviewed;
  try {
    reviewed = reviewFlashcard(cards[index], body.result, new Date());
  } catch (error) {
    error.status = 400;
    throw error;
  }
  cards[index] = reviewed;
  await store.saveNotebook(notebook);
  sendJson(res, 200, {
    card: reviewed,
    stats: flashcardStats(cards)
  });
}

async function handleCreateExam(req, res, id) {
  const config = ensureAiOrThrow();
  const notebook = await getNotebookOrThrow(id);
  const body = await requireJson(req);
  const count = Number(body.questionCount);
  if (![5, 10, 15].includes(count)) {
    const error = new Error("Choose 5, 10 or 15 questions.");
    error.status = 400;
    throw error;
  }
  const durationMinutes = Number(body.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 240) {
    const error = new Error("Choose an exam duration between 1 and 240 minutes.");
    error.status = 400;
    throw error;
  }
  if (!notebook.sources?.length) {
    const error = new Error("This notebook has no extracted sources.");
    error.status = 400;
    throw error;
  }
  const avoidPrompts = (notebook.exams || []).flatMap((exam) =>
    (exam.questions || []).map((question) => question.prompt)
  );
  const generated = await generateExam(config, {
    title: notebook.title,
    subject: notebook.subject,
    sources: notebook.sources,
    count,
    avoidPrompts
  });
  const now = new Date().toISOString();
  const exam = {
    id: newId("ex"),
    number: (notebook.exams || []).length + 1,
    title: `Mock exam ${String((notebook.exams || []).length + 1).padStart(2, "0")}`,
    createdAt: now,
    durationMinutes,
    status: "ready",
    questions: generated.questions,
    totalMarks: examTotalMarks(generated.questions),
    model: generated.model,
    sourceRevision: notebook.sourceRevision || 1,
    coverage: {
      truncated: Boolean(generated.truncated),
      includedSourceIds: generated.includedIds || [],
      totalSourceCount: notebook.sources.length
    },
    attempts: []
  };
  notebook.exams = notebook.exams || [];
  notebook.exams.push(exam);
  await store.saveNotebook(notebook);
  sendJson(res, 201, { examId: exam.id, exam: publicExam(exam) });
}

function findExam(notebook, examId) {
  const exam = (notebook.exams || []).find((item) => item.id === examId);
  if (!exam) {
    const error = new Error("Exam not found.");
    error.status = 404;
    throw error;
  }
  return exam;
}

async function handleGetExam(req, res, id, examId) {
  const notebook = await getNotebookOrThrow(id);
  const exam = findExam(notebook, examId);
  sendJson(res, 200, {
    notebook: {
      id: notebook.id,
      title: notebook.title,
      subject: notebook.subject,
      isDemo: Boolean(notebook.isDemo)
    },
    exam: publicExam(exam)
  });
}

async function handleGradeExam(req, res, id, examId) {
  const notebook = await getNotebookOrThrow(id);
  const exam = findExam(notebook, examId);
  if (exam.status === "completed" && exam.attempts?.length) {
    sendJson(res, 409, {
      error: "This exam has already been marked.",
      attemptId: exam.attempts[exam.attempts.length - 1].id
    });
    return;
  }
  const body = await requireJson(req);
  if (!body.answers || typeof body.answers !== "object" || Array.isArray(body.answers)) {
    const error = new Error("The exam responses were missing.");
    error.status = 400;
    throw error;
  }

  const config = getAiConfig();
  const hasShort = exam.questions.some((question) => question.type === "short");
  if (hasShort && !config.enabled) {
    throw new AiProviderError(
      "This exam has written answers that need the AI marker. Connect Azure in .env and try again.",
      503
    );
  }

  let attempt;
  try {
    attempt = await markExam(exam, body.answers, {
      timeUsedSeconds: body.timeUsedSeconds,
      shortGrader: hasShort
        ? ({ question, response }) =>
            gradeShortAnswer(config, { question, sources: notebook.sources, response })
        : null
    });
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    console.error("[grading] Could not mark exam:", error?.message || error);
    throw error;
  }

  exam.attempts = exam.attempts || [];
  exam.attempts.push(attempt);
  exam.status = "completed";
  exam.completedAt = attempt.submittedAt;
  const newMistakes = buildMistakeEntries(exam, attempt);
  notebook.mistakes = mergeMistakes(notebook.mistakes, newMistakes);
  await store.saveNotebook(notebook);
  sendJson(res, 200, {
    attemptId: attempt.id,
    attempt: {
      id: attempt.id,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage
    },
    mistakesAdded: newMistakes.length
  });
}

function resultPayload(notebook, exam, attempt) {
  const answerByQuestion = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
  return {
    notebook: {
      id: notebook.id,
      title: notebook.title,
      subject: notebook.subject,
      isDemo: Boolean(notebook.isDemo)
    },
    exam: {
      id: exam.id,
      number: exam.number,
      title: exam.title,
      createdAt: exam.createdAt,
      durationMinutes: exam.durationMinutes,
      totalMarks: exam.totalMarks,
      coverage: exam.coverage || null
    },
    attempt: {
      id: attempt.id,
      submittedAt: attempt.submittedAt,
      timeUsedSeconds: attempt.timeUsedSeconds,
      marksEarned: attempt.marksEarned,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage
    },
    questions: exam.questions.map((question) => {
      const answer = answerByQuestion.get(question.id);
      return {
        ...question,
        response: answer?.response ?? null,
        marksAwarded: answer?.marksAwarded ?? 0,
        maxMarks: answer?.maxMarks ?? question.marks,
        feedback: answer?.feedback || "",
        correct: Boolean(answer?.correct)
      };
    }),
    sources: sourcesForView(notebook)
  };
}

async function handleResolveMistake(req, res, id, mistakeId) {
  const notebook = await getNotebookOrThrow(id);
  const list = Array.isArray(notebook.mistakes) ? notebook.mistakes : [];
  const entry = list.find((item) => item.id === mistakeId);
  if (!entry) {
    const error = new Error("Mistake not found.");
    error.status = 404;
    throw error;
  }
  const body = await requireJson(req);
  if (typeof body.resolved !== "boolean") {
    const error = new Error("Send { resolved: true } or { resolved: false }.");
    error.status = 400;
    throw error;
  }
  entry.resolvedAt = body.resolved ? new Date().toISOString() : null;
  await store.saveNotebook(notebook);
  sendJson(res, 200, {
    mistake: entry,
    mistakes: notebook.mistakes,
    mistakeStats: mistakeStats(notebook.mistakes)
  });
}

async function handleDeleteMistake(req, res, id, mistakeId) {
  const notebook = await getNotebookOrThrow(id);
  const list = Array.isArray(notebook.mistakes) ? notebook.mistakes : [];
  const next = list.filter((item) => item.id !== mistakeId);
  if (next.length === list.length) {
    const error = new Error("Mistake not found.");
    error.status = 404;
    throw error;
  }
  notebook.mistakes = next;
  await store.saveNotebook(notebook);
  sendJson(res, 200, {
    mistakes: notebook.mistakes,
    mistakeStats: mistakeStats(notebook.mistakes)
  });
}

async function handleMistakeFlashcards(req, res, id) {
  const notebook = await getNotebookOrThrow(id);
  const validSourceIds = (notebook.sources || []).map((source) => source.id);
  const cards = mistakeCards(notebook.mistakes, { validSourceIds });
  if (!cards.length) {
    const error = new Error("There are no open mistakes to turn into flashcards.");
    error.status = 400;
    throw error;
  }
  const { deck, added } = appendMistakeCards(notebook.flashcards, cards, new Date());
  if (!added) {
    const error = new Error("Every open mistake is already in your flashcard deck.");
    error.status = 409;
    throw error;
  }
  notebook.flashcards = deck;
  notebook.flashcards.sourceRevision = notebook.sourceRevision || 1;
  await store.saveNotebook(notebook);
  sendJson(res, 201, {
    added,
    flashcards: notebook.flashcards,
    stats: flashcardStats(notebook.flashcards.cards),
    mistakeStats: mistakeStats(notebook.mistakes)
  });
}

async function handleGetResult(req, res, id, examId, attemptId) {
  const notebook = await getNotebookOrThrow(id);
  const exam = findExam(notebook, examId);
  const attempt = (exam.attempts || []).find((item) => item.id === attemptId);
  if (!attempt) {
    const error = new Error("Result not found.");
    error.status = 404;
    throw error;
  }
  sendJson(res, 200, resultPayload(notebook, exam, attempt));
}

async function handleSourcePageImage(req, res, id, sourceId) {
  const notebook = await getNotebookOrThrow(id);
  const source = (notebook.sources || []).find((item) => item.id === sourceId);
  if (!source) {
    const error = new Error("Source not found.");
    error.status = 404;
    throw error;
  }
  if (source.kind !== "pdf") {
    const error = new Error("Page images are only available for PDF sources.");
    error.status = 404;
    throw error;
  }
  const file = (notebook.files || []).find((item) => item.id === source.fileId);
  if (!file?.storedName) {
    const error = new Error(
      "This notebook was uploaded before page previews were added. Re-upload it to keep the PDF and render page images."
    );
    error.status = 404;
    throw error;
  }
  const pageMatch = /^p\.\s*(\d+)$/i.exec(source.locator || "");
  if (!pageMatch) {
    const error = new Error("This source has no usable page number.");
    error.status = 404;
    throw error;
  }
  const pageNumber = Number(pageMatch[1]);

  let image = await store.readPageImage(id, sourceId);
  if (!image) {
    const original = await store.readOriginal(id, file.storedName);
    if (!original) {
      const error = new Error("The original PDF for this notebook is no longer available.");
      error.status = 404;
      throw error;
    }
    let parser;
    try {
      parser = new PDFParse({ data: original });
      const rendered = await parser.getScreenshot({ partial: [pageNumber], desiredWidth: 1400 });
      const page = rendered.pages?.[0];
      if (!page?.data?.length) throw new Error("No page image was returned.");
      image = Buffer.from(page.data);
      await store.savePageImage(id, sourceId, image);
    } catch (error) {
      console.error("[page-image] Could not render the source page:", error?.message || error);
      const wrapped = new Error("Could not render this PDF page. Try viewing the extracted text instead.");
      wrapped.status = 422;
      throw wrapped;
    } finally {
      if (parser) {
        try {
          await parser.destroy();
        } catch {
          /* ignore cleanup errors */
        }
      }
    }
  }
  res.writeHead(200, {
    "content-type": "image/png",
    "content-length": image.length,
    "cache-control": "private, max-age=3600"
  });
  res.end(image);
}

async function serveAsset(res, rootDir, relativePath) {
  const root = path.resolve(rootDir);
  const filePath = path.resolve(root, `.${relativePath}`);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) return false;
  let info;
  try {
    info = await stat(filePath);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;
  const body = await readFile(filePath);
  res.writeHead(200, {
    "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
    "content-length": body.length,
    "cache-control": "no-store"
  });
  res.end(body);
  return true;
}

async function handleApi(req, res, pathname) {
  const method = req.method || "GET";
  const segments = pathname.split("/").filter(Boolean);

  if (pathname === "/api/health" && method === "GET") {
    const config = getAiConfig();
    sendJson(res, 200, {
      ok: true,
      name: "Marked",
      ai: { enabled: config.enabled, model: config.enabled ? config.model : null },
      acceptedExtensions: ACCEPTED_EXTENSIONS,
      maxFileBytes: MAX_FILE_BYTES,
      demoNotebookId: "demo-bayes"
    });
    return;
  }

  if (pathname === "/api/notebooks" && method === "GET") {
    const notebooks = await store.listNotebooks();
    sendJson(res, 200, { notebooks: notebooks.map(notebookSummary) });
    return;
  }
  if (pathname === "/api/notebooks" && method === "POST") {
    await createNotebookFromUpload(req, res);
    return;
  }
  if ((pathname === "/api/library" || pathname === "/api/subjects") && method === "GET") {
    await handleLibrary(req, res);
    return;
  }
  if (pathname === "/api/subjects" && method === "POST") {
    await handleCreateSubject(req, res);
    return;
  }

  const parts = segments.slice(1).map((part) => decodeURIComponent(part));
  if (parts[0] === "subjects" && parts[1]) {
    const subjectId = parts[1];
    const subject = await getSubjectOrThrow(subjectId);
    if (parts.length === 2 && method === "GET") {
      sendJson(res, 200, await subjectView(subject));
      return;
    }
    if (parts.length === 3 && parts[2] === "papers" && method === "POST") {
      await handleUploadPastPapers(req, res, subjectId);
      return;
    }
    if (parts.length === 4 && parts[2] === "papers" && parts[3] === "analyze" && method === "POST") {
      await handleAnalyzePastPapers(req, res, subjectId);
      return;
    }
    if (parts.length === 4 && parts[2] === "papers" && parts[3] === "answers" && method === "POST") {
      await handlePastPaperAnswers(req, res, subjectId);
      return;
    }
    if (parts.length === 3 && parts[2] === "exams" && method === "POST") {
      await handleCreateSubjectExam(req, res, subjectId);
      return;
    }
    if (parts.length === 4 && parts[2] === "exams" && method === "GET") {
      await handleGetSubjectExam(req, res, subjectId, parts[3]);
      return;
    }
    if (parts.length === 5 && parts[2] === "exams" && parts[4] === "grade" && method === "POST") {
      await handleGradeSubjectExam(req, res, subjectId, parts[3]);
      return;
    }
    if (
      parts.length === 6 &&
      parts[2] === "exams" &&
      parts[4] === "attempts" &&
      method === "GET"
    ) {
      await handleGetSubjectResult(req, res, subjectId, parts[3], parts[5]);
      return;
    }
  }
  if (parts[0] === "notebooks" && parts[1] && safeNotebookId(parts[1])) {
    const id = parts[1];
    if (parts.length === 2) {
      if (method === "GET") {
        const notebook = await getNotebookOrThrow(id);
        sendJson(res, 200, notebookView(notebook));
        return;
      }
      if (method === "DELETE") {
        const notebook = await getNotebookOrThrow(id);
        if (notebook.isDemo) {
          const error = new Error("The sample notebook cannot be deleted. Use Reset sample instead.");
          error.status = 400;
          throw error;
        }
        await store.deleteNotebook(id);
        sendJson(res, 200, { ok: true });
        return;
      }
    }
    if (parts.length === 3 && parts[2] === "brief" && method === "POST") {
      await handleCreateBrief(req, res, id);
      return;
    }
    if (parts.length === 4 && parts[2] === "brief" && parts[3] === "visual" && method === "POST") {
      await handleGenerateBriefVisual(req, res, id);
      return;
    }
    if (parts.length === 3 && parts[2] === "files" && method === "POST") {
      await handleAppendFiles(req, res, id);
      return;
    }
    if (parts.length === 3 && parts[2] === "plan" && method === "POST") {
      await handleUpdatePlan(req, res, id);
      return;
    }
    if (parts.length === 3 && parts[2] === "flashcards" && method === "POST") {
      await handleCreateFlashcards(req, res, id);
      return;
    }
    if (
      parts.length === 5 &&
      parts[2] === "flashcards" &&
      parts[4] === "review" &&
      method === "POST"
    ) {
      await handleReviewFlashcard(req, res, id, parts[3]);
      return;
    }
    if (parts.length === 4 && parts[2] === "mistakes" && parts[3] === "flashcards" && method === "POST") {
      await handleMistakeFlashcards(req, res, id);
      return;
    }
    if (parts.length === 4 && parts[2] === "mistakes" && method === "DELETE") {
      await handleDeleteMistake(req, res, id, parts[3]);
      return;
    }
    if (parts.length === 5 && parts[2] === "mistakes" && parts[4] === "resolve" && method === "POST") {
      await handleResolveMistake(req, res, id, parts[3]);
      return;
    }
    if (parts.length === 3 && parts[2] === "exams" && method === "POST") {
      await handleCreateExam(req, res, id);
      return;
    }
    if (parts.length === 4 && parts[2] === "exams" && method === "GET") {
      await handleGetExam(req, res, id, parts[3]);
      return;
    }
    if (parts.length === 5 && parts[2] === "sources" && parts[4] === "page-image" && method === "GET") {
      await handleSourcePageImage(req, res, id, parts[3]);
      return;
    }
    if (parts.length === 5 && parts[2] === "exams" && parts[4] === "grade" && method === "POST") {
      await handleGradeExam(req, res, id, parts[3]);
      return;
    }
    if (
      parts.length === 6 &&
      parts[2] === "exams" &&
      parts[4] === "attempts" &&
      method === "GET"
    ) {
      await handleGetResult(req, res, id, parts[3], parts[5]);
      return;
    }
  }

  if (pathname === "/api/demo/reset" && method === "POST") {
    const demo = await store.resetDemo();
    if (!demo) {
      sendJson(res, 500, { error: "The sample notebook is missing from this build." });
      return;
    }
    sendJson(res, 200, { id: demo.id });
    return;
  }

  sendJson(res, 404, { error: "Unknown API route." });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(res, 405, "Method not allowed.");
      return;
    }
    if (url.pathname.startsWith("/vendor/katex/")) {
      const served = await serveAsset(res, KATEX_DIR, url.pathname.slice("/vendor/katex".length));
      if (!served) sendText(res, 404, "Not found.");
      return;
    }
    const served = await serveAsset(res, PUBLIC_DIR, url.pathname === "/" ? "/index.html" : url.pathname);
    if (!served) sendText(res, 404, "Not found.");
  } catch (error) {
    const status =
      error instanceof ExtractionError ||
      error instanceof UploadError ||
      error instanceof AiProviderError
        ? error.status
        : Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
          ? error.status
          : 500;
    if (status >= 500 || (status >= 400 && status !== 404)) {
      console.error(`[server] ${req.method} ${req.url}:`, error?.message || error);
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    sendJson(res, status, { error: error?.message || "Something went wrong." });
  }
});

server.listen(port, host, () => {
  const config = getAiConfig();
  console.log(`Marked is running at http://${host}:${port}`);
  console.log(
    config.enabled
      ? `AI generation: ON (${config.model})`
      : "AI generation: OFF — uploads parse, and the sample notebook works fully."
  );
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
