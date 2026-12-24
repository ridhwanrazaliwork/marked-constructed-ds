import { randomUUID } from "node:crypto";
import { readFile, readdir, mkdir, writeFile, rename, unlink, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { flashcardStats } from "./flashcards.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(HERE, "..");
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}$/;

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
}

export function emptyNotebook({
  title,
  subject = "",
  subjectId = null,
  examDate = null,
  dailyMinutes = null
} = {}) {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: newId("nb"),
    title: title || "Untitled notebook",
    subject: subject || "",
    subjectId: subjectId || null,
    sourceRevision: 1,
    examDate: examDate || null,
    dailyMinutes: dailyMinutes || null,
    createdAt: now,
    updatedAt: now,
    isDemo: false,
    files: [],
    sources: [],
    brief: null,
    exams: [],
    flashcards: null,
    mistakes: []
  };
}

export function notebookSummary(notebook) {
  const exams = notebook.exams || [];
  const attempts = [];
  for (const exam of exams) {
    for (const attempt of exam.attempts || []) {
      attempts.push({
        examId: exam.id,
        examNumber: exam.number,
        attemptId: attempt.id,
        marksEarned: attempt.marksEarned,
        totalMarks: attempt.totalMarks,
        percentage: attempt.percentage,
        submittedAt: attempt.submittedAt
      });
    }
  }
  attempts.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
  const lastAttempt = attempts[0] || null;
  const bestPercentage = attempts.length
    ? Math.max(...attempts.map((attempt) => attempt.percentage))
    : null;
  const cards = notebook.flashcards?.cards || [];
  const cardStats = flashcardStats(cards);
  return {
    id: notebook.id,
    title: notebook.title,
    subject: notebook.subject || "",
    subjectId: notebook.subjectId || null,
    sourceRevision: notebook.sourceRevision || 1,
    createdAt: notebook.createdAt,
    updatedAt: notebook.updatedAt,
    examDate: notebook.examDate || null,
    dailyMinutes: notebook.dailyMinutes || null,
    isDemo: Boolean(notebook.isDemo),
    sourceCount: (notebook.files || []).length,
    unitCount: (notebook.files || []).reduce((sum, file) => sum + (file.unitCount || 0), 0),
    sourceBlockCount: (notebook.sources || []).length,
    briefReady: Boolean(notebook.brief),
    examCount: exams.length,
    attemptCount: attempts.length,
    flashcardCount: cards.length,
    flashcardDueCount: cardStats.due,
    bestPercentage,
    lastAttempt
  };
}

export function safeNotebookId(id) {
  return typeof id === "string" && ID_PATTERN.test(id);
}

export class NotebookStore {
  constructor(dataDir = process.env.MARKED_DATA_DIR || path.join(PROJECT_ROOT, "data")) {
    this.dataDir = path.resolve(dataDir);
    this.notebooksDir = path.join(this.dataDir, "notebooks");
    this.originalsDir = path.join(this.dataDir, "originals");
    this.rendersDir = path.join(this.dataDir, "renders");
  }

  async init() {
    await Promise.all([
      mkdir(this.notebooksDir, { recursive: true }),
      mkdir(this.originalsDir, { recursive: true }),
      mkdir(this.rendersDir, { recursive: true })
    ]);
  }

  notebookPath(id) {
    if (!safeNotebookId(id)) throw new Error("Invalid notebook id.");
    return path.join(this.notebooksDir, `${id}.json`);
  }

  async listNotebooks() {
    await this.init();
    const entries = await readdir(this.notebooksDir).catch(() => []);
    const notebooks = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      try {
        const raw = await readFile(path.join(this.notebooksDir, entry), "utf8");
        const notebook = JSON.parse(raw);
        if (notebook?.id) notebooks.push(notebook);
      } catch {
        /* A corrupt local file should not break the library. */
      }
    }
    notebooks.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return notebooks;
  }

  async getNotebook(id) {
    if (!safeNotebookId(id)) return null;
    try {
      const raw = await readFile(this.notebookPath(id), "utf8");
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async saveNotebook(notebook) {
    await this.init();
    if (!notebook?.id || !safeNotebookId(notebook.id)) throw new Error("Invalid notebook id.");
    notebook.updatedAt = new Date().toISOString();
    const target = this.notebookPath(notebook.id);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(notebook, null, 2), "utf8");
    await rename(tmp, target);
    return notebook;
  }

  async createNotebook(notebook) {
    if (!notebook.id) notebook.id = newId("nb");
    await this.saveNotebook(notebook);
    return notebook;
  }

  async deleteNotebook(id) {
    if (!safeNotebookId(id)) return false;
    try {
      await unlink(this.notebookPath(id));
      await rm(path.join(this.originalsDir, id), { recursive: true, force: true });
      await rm(path.join(this.rendersDir, id), { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }

  originalPath(notebookId, storedName) {
    if (!safeNotebookId(notebookId)) throw new Error("Invalid notebook id.");
    if (path.basename(storedName) !== storedName) throw new Error("Invalid stored filename.");
    return path.join(this.originalsDir, notebookId, storedName);
  }

  pageImagePath(notebookId, sourceId) {
    if (!safeNotebookId(notebookId) || !safeNotebookId(sourceId)) {
      throw new Error("Invalid page image id.");
    }
    return path.join(this.rendersDir, notebookId, `${sourceId}.png`);
  }

  async saveOriginal(notebookId, storedName, buffer) {
    const target = this.originalPath(notebookId, storedName);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
  }

  async readOriginal(notebookId, storedName) {
    try {
      return await readFile(this.originalPath(notebookId, storedName));
    } catch {
      return null;
    }
  }

  async savePageImage(notebookId, sourceId, buffer) {
    const target = this.pageImagePath(notebookId, sourceId);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
  }

  async readPageImage(notebookId, sourceId) {
    try {
      return await readFile(this.pageImagePath(notebookId, sourceId));
    } catch {
      return null;
    }
  }

  async ensureDemo(seedFile = path.join(PROJECT_ROOT, "seed", "demo-notebook.json")) {
    await this.init();
    let seed;
    try {
      seed = JSON.parse(await readFile(seedFile, "utf8"));
    } catch {
      return null;
    }
    const existing = await this.getNotebook(seed.id);
    if (existing) return existing;
    seed.isDemo = true;
    await this.saveNotebook(seed);
    return seed;
  }

  async resetDemo(seedFile = path.join(PROJECT_ROOT, "seed", "demo-notebook.json")) {
    let seed;
    try {
      seed = JSON.parse(await readFile(seedFile, "utf8"));
    } catch {
      return null;
    }
    seed.isDemo = true;
    await this.saveNotebook(seed);
    return seed;
  }
}
