import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NotebookStore, emptyNotebook, notebookSummary, safeNotebookId } from "../lib/store.mjs";

test("a notebook round-trips through local storage and exposes a useful summary", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "marked-store-"));
  try {
    const store = new NotebookStore(dir);
    await store.init();
    const notebook = emptyNotebook({ title: "Test notebook", subject: "Testing" });
    notebook.files = [{ id: "f1", name: "notes.pdf", kind: "pdf", unitCount: 3, unit: "pages", storedName: "f1.pdf" }];
    notebook.sources = [{ id: "s1", locator: "p. 1", text: "hello" }];
    notebook.brief = { overview: "x", sections: [], keyTerms: [] };
    notebook.exams = [
      {
        id: "ex1",
        number: 1,
        title: "Mock exam 01",
        questions: [],
        attempts: [
          {
            id: "a1",
            submittedAt: "2026-12-23T12:00:00.000Z",
            marksEarned: 8,
            totalMarks: 10,
            percentage: 80
          }
        ]
      }
    ];
    await store.createNotebook(notebook);
    const loaded = await store.getNotebook(notebook.id);
    assert.equal(loaded.title, "Test notebook");
    assert.equal(loaded.brief.overview, "x");
    const listed = await store.listNotebooks();
    assert.equal(listed.length, 1);
    const summary = notebookSummary(loaded);
    assert.equal(summary.sourceCount, 1);
    assert.equal(summary.unitCount, 3);
    assert.equal(summary.briefReady, true);
    assert.equal(summary.examCount, 1);
    assert.equal(summary.lastAttempt.percentage, 80);
    assert.equal(summary.bestPercentage, 80);
    assert.equal(safeNotebookId("../outside"), false);
    await store.saveOriginal(notebook.id, "f1.pdf", Buffer.from("pdf-original"));
    assert.equal((await store.readOriginal(notebook.id, "f1.pdf")).toString(), "pdf-original");
    await store.savePageImage(notebook.id, "s1", Buffer.from("png-render"));
    assert.equal((await store.readPageImage(notebook.id, "s1")).toString(), "png-render");
    assert.throws(() => store.originalPath(notebook.id, "../outside.pdf"), /Invalid stored filename/);
    assert.equal(await store.deleteNotebook(notebook.id), true);
    assert.equal(await store.getNotebook(notebook.id), null);
    assert.equal(await store.readOriginal(notebook.id, "f1.pdf"), null);
    assert.equal(await store.readPageImage(notebook.id, "s1"), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the included sample notebook is valid JSON with consistent citations", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "marked-seed-check-"));
  try {
    const store = new NotebookStore(dir);
    const seed = await store.ensureDemo();
    assert.equal(seed.id, "demo-bayes");
    const ids = new Set(seed.sources.map((source) => source.id));
    for (const section of seed.brief.sections) {
      for (const id of section.sourceIds) assert.equal(ids.has(id), true);
    }
    for (const term of seed.brief.keyTerms) {
      for (const id of term.sourceIds) assert.equal(ids.has(id), true);
    }
    for (const question of seed.exams[0].questions) {
      for (const id of question.sourceIds) assert.equal(ids.has(id), true);
    }
    assert.equal(seed.brief.diagram.type, "flow");
    for (const step of seed.brief.diagram.steps) {
      for (const id of step.sourceIds) assert.equal(ids.has(id), true);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
