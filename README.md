# Marked

**Turn your notes into a cited study brief, marked mock exams, and a plan for what to fix next.**

Marked is a working, local-first study app built for ConstructEd 2026.

![Marked home page](docs/screenshots/home.png)

> Looking for the architecture deep dive, API reference, verification history, and extended limitations? See **[README_DETAILED.md](README_DETAILED.md)**.

## The problem

Students end up with notes everywhere: PDFs, slides, handwriting, highlights, and past papers. Rereading feels productive, but an exam asks for recall, application, and explanation with the notes closed.

Practice is also hard to set up. A student has to decide what matters, write questions, mark their own answers, work out why a solution failed, and then remember what to study next. Generic AI quiz tools can generate questions, but the practice is often loosely connected to the learner's notes, the score does not explain the lost mark, and the result does not become a study action.

Marked closes that loop: **source → study → practice → mark → fix the gap → plan the next session**.

## What it does

### Organise, upload, and practise

- **Subject → Topic → sources.** Subjects hold topic notebooks, past papers, and subject-level mock exams. The Library, breadcrumbs, and grouped Study / Practice / Plan / Material rail keep navigation clear.
- **Upload or append notes.** Add up to five PDF, PPTX, DOCX, image, text, or Markdown files, up to 15 MB each. Scanned files use OCR. Every extracted block keeps a page, slide, or document locator.
- **Keep older material safe.** Appending files never erases existing sources or generated material. Duplicate files are detected by content hash, and older briefs or exams stay visible with an out-of-date warning.
- **Learn from past papers.** Past papers live at subject level. Marked extracts a cited pattern report, writes worked answers for the original questions, and can shape a fresh subject mock around that pattern.

### Study with evidence

- **Guided, cited study brief.** Marked builds focused sections with explanations, bullets, formulas, key terms, and original worked examples. Claims stay tied to source passages.
- **Source-grounded visual notes.** Marked can render a process flow, comparison, numeric plot, or an automatic interactive 3D preview for an atom, solar system, cell, or volcano.
- **Try a plot.** A manual plot hint is considered only when the notes contain real numeric values. It still has to pass the normal grounding and validation checks.
- **Interactive Bayes lab.** On the Probability sample, move prevalence, sensitivity, and specificity to update PPV, counts, and the curve instantly. This is deterministic client-side maths with no model call.
- **Flashcards.** Generate 6–16 cited cards. **Again** returns a card in 10 minutes; **Got it** schedules 1 day, 3 days, and then longer gaps. The seeded 10-card deck works without an API key.

### Sit, mark, fix, and plan

- **Timed mock exams.** Choose a mix of multiple-choice, calculation, and written questions. Prompts are self-contained, answer keys stay hidden, and answers and remaining time survive a reload.
- **Transparent marking.** Multiple-choice and numeric answers are graded by fixed rules. Written answers use the question's rubric and AI feedback with partial credit. Results show the mark, topic breakdown, expected answer, explanation, misconception notes, and source.
- **Mistake notes.** Every missed question becomes a note showing the student's answer, correct answer, feedback, and citation. Mark it fixed or turn it into a revision flashcard.
- **Study plan.** A deterministic calendar combines exam date, daily minutes, brief sections, weak topics, due cards, and open mistakes. A weak-topic map links trouble spots to related brief sections.
- **Fresh retakes.** Previous prompts are passed back to the generator to reduce repeats.
- **Readable sources.** Citations open the original PDF page where available, with extracted text as a fallback.

## How LangGraph is used

LangGraph coordinates two workflows. Validation still decides whether model output is allowed to reach the student.

### Guided study brief

    plan topics and coverage checklist
      → write one focused section
      → validate; retry malformed output
      → review the complete draft against the original notes
      → repair flagged sections
      → final coverage check

The planner separates substantial topics and lists formulas, methods, and worked examples that must survive. A coverage reviewer then checks the assembled brief against the sources and sends real gaps back for a source-grounded rewrite.

### Visual router

    route → generate → validate → repair → fallback

The router chooses the visual format that best fits the notes. The model returns a structured spec, not executable code. Marked validates dimensions, values, labels, and citations before rendering. Invalid output gets a repair attempt; if it still fails, Marked falls back to a safe cited format.

Manual plot selection only increases the chance of getting a chart. It never guarantees one. Interactive 3D remains automatic and limited to the four supported presets; forcing 3D onto unrelated notes produced misleading analogies, so there is no manual 3D button.

## Run it

### Quick start on this Windows machine

1. Open the **marked** folder.
2. Double-click **start-marked.cmd**.
3. Marked opens at <http://127.0.0.1:4180>.
4. Keep the Marked terminal window open. Press **Ctrl+C** or close it to stop the server.

The launcher finds Node on PATH first, then falls back to the workspace's preinstalled runtime. **run-marked.ps1** contains the startup logic.

### Fresh machine

Requirements: Node.js 20+ and pnpm or npm. Tested on Windows 11 with Chrome.

    cd marked
    pnpm install
    Copy-Item .env.example .env
    pnpm start

Open <http://127.0.0.1:4180>.

### AI configuration

Marked uses Azure OpenAI Responses API with gpt-5.4-mini. Fill in the gitignored **.env**:

    AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/openai/v1
    AZURE_OPENAI_API_KEY=your-key
    AZURE_OPENAI_DEPLOYMENT=gpt-5.4-mini
    AZURE_OPENAI_REASONING_EFFORT=low

Keys stay on the server. Never commit **.env**.

Without a key, Marked runs in **Preview mode**: uploads still extract, and the included **Bayes' theorem, plainly** sample works fully with its brief, flashcards, exam, marking, and plan. AI generation buttons are disabled with a clear explanation.

Local notebooks, extracted sources, attempts, and generated material live under **data/**, which is gitignored. The sample notebook is reseeded on startup if needed.

### Tests

    pnpm test

or:

    node tests/run.mjs

The current suite has 49 passing checks.

## Screenshots

### Study material

![A generated study brief](docs/screenshots/study-brief.png)

![A router-generated line plot in the study brief](docs/screenshots/visual-router-plot.png)

![A router-generated interactive atom preset in the study brief](docs/screenshots/visual-router-3d.png)

![The interactive Bayes prevalence lab](docs/screenshots/bayes-lab.png)

![A source-grounded flashcard due for retrieval practice](docs/screenshots/flashcards.png)

### Practice and feedback

![The exam player](docs/screenshots/exam.png)

![A marked exam with per-question feedback](docs/screenshots/marked-result.png)

![Misconception feedback on a wrong MCQ and a missed numeric question](docs/screenshots/misconception-feedback.png)

![Opening the original PDF page from a source card](docs/screenshots/source-page-preview.png)

### Planning and organisation

![A deterministic study calendar shaped by marked topics and due cards](docs/screenshots/study-calendar.png)

![The dedicated subject and topic library](docs/screenshots/library.png)

![A subject container with its next step, workflow and topics](docs/screenshots/subject-overview.png)

---

For detailed architecture, API routes, processing rules, QA notes, and the original long-form documentation, see **[README_DETAILED.md](README_DETAILED.md)**. The detailed reference is preserved as a technical archive; this README is the current quick overview.
