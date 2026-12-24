import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newId, PROJECT_ROOT } from "./store.mjs";

function cleanName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function emptySubject(name) {
  const now = new Date().toISOString();
  return {
    id: newId("sub"),
    name: cleanName(name) || "General",
    createdAt: now,
    updatedAt: now,
    paperRevision: 1,
    pastPapers: [],
    pastPaperAnalysis: null,
    pastPaperAnswers: null,
    exams: []
  };
}

export class SubjectStore {
  constructor(dataDir = process.env.MARKED_DATA_DIR || path.join(PROJECT_ROOT, "data")) {
    this.dataDir = path.resolve(dataDir);
    this.file = path.join(this.dataDir, "subjects.json");
    this.data = { schemaVersion: 1, subjects: [] };
  }

  async init() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw);
      this.data = {
        schemaVersion: 1,
        subjects: Array.isArray(parsed?.subjects)
          ? parsed.subjects.map((subject) => ({
              ...subject,
              pastPapers: subject.pastPapers || [],
              exams: subject.exams || [],
              paperRevision: subject.paperRevision || 1
            }))
          : []
      };
    } catch {
      this.data = { schemaVersion: 1, subjects: [] };
    }
    return this.data.subjects;
  }

  async flush() {
    const target = this.file;
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 2), "utf8");
    await rename(tmp, target);
  }

  async listSubjects() {
    return this.data.subjects;
  }

  async getSubject(id) {
    return this.data.subjects.find((subject) => subject.id === id) || null;
  }

  async ensureSubject(name) {
    const cleaned = cleanName(name) || "General";
    const found = this.data.subjects.find(
      (subject) => String(subject.name).toLowerCase() === cleaned.toLowerCase()
    );
    if (found) return found;
    const subject = emptySubject(cleaned);
    this.data.subjects.push(subject);
    await this.flush();
    return subject;
  }

  async saveSubject(subject) {
    if (!subject?.id) throw new Error("Invalid subject.");
    subject.updatedAt = new Date().toISOString();
    const index = this.data.subjects.findIndex((item) => item.id === subject.id);
    if (index < 0) this.data.subjects.push(subject);
    else this.data.subjects[index] = subject;
    await this.flush();
    return subject;
  }
}
