# Marked

**Upload your notes → get a cited study brief → sit a marked mock exam → see exactly where each mark came from.**

Marked is a working, local-first web app built for ConstructEd 2026. It is the upload-first pivot approved in [the direction plan](../DIRECTION_PLAN.md); the older `three-straight` prototype application code was left unchanged.

![Marked home page](docs/screenshots/home.png)

## Design direction

The current interface is a deliberate **Terminal Industries-inspired** editorial/industrial system: deep petrol ink (`#052424`) on an off-white hairline grid, one lime accent (`#abff02`) used as punctuation, tight wide grotesk display type, small uppercase mono labels, and a floating glass navigation bar. The home hero and the method band are full-bleed dark petrol; the result hero turns the mark itself into the loudest object on the page. The visual-note panel is the same dark/lime language so the AI-native pieces feel like part of the product, not bolted-on widgets.

We used [Terminal Industries](https://terminal-industries.com/) (Awwwards SOTD/SOTM, September 2025; [award page](https://www.awwwards.com/sites/terminal-industries)) as a reference for composition, rhythm and restraint — not as a layout or asset to copy. Typography is self-hosted: **Inter Tight** for display/body and **Geist Mono** for labels. Both are served from `public/fonts/` with their licence files; no CDN font request is made.

## What works now

- Work in a real **Subject → Topic → sources** hierarchy. Each subject is one container; it can hold several topic notebooks, past papers and subject-level mock exams. Existing notebooks were auto-attached to containers by their old `subject` value (Probability and Machine learning); no notebook content was deleted.
- Browse everything in a dedicated **Library** page (`#/library`) with subject cards, topic links, progress counts and a new-subject form. The home page is now the guided start, not a duplicate notebook list.
- Navigation is now grouped and explicit: breadcrumbs on subject/topic pages, a persistent desktop rail (sticky wrapped rail on mobile) for Study / Practice / Plan / Material, a topic-switcher rail on subjects, and context-aware top actions (Add files, Regenerate brief, New mock exam). The upload flow asks you to **choose an existing subject or create a new one**; names are matched ignoring letter case and an existing-name hint is shown before upload.
- Create a topic from up to five PDF, PPTX, DOCX, PNG/JPG/WEBP image, TXT or Markdown files (15 MB each). Scanned PDFs and photos are OCR'd page by page with the Azure vision model (`gpt-5.4-mini`). **Append more files later** to an existing topic: append adds sources without replacing files, brief or exams. Files are deduped by SHA-256 content hash (a renamed copy is still caught), and stale briefs/flashcards/exams stay visible with a regenerate warning.
- Upload **past papers at subject level**, separate from topic notes. Marked validates and dedupes them, extracts a cited pattern report (focus topics, question formats, recurring traps, recommended actions), writes worked answers per question, and can shape a fresh subject mock exam to the pattern.
- Build a **subject-level exam** by picking one or more topics. Marked combines their cited sources, keeps per-question origin citations/page previews, marks the attempt and lets you retake with fresh questions. The subject exam history shows marks and opens the same detailed result review.
- Follow a clearer flow: create/choose subject → add a topic → set the plan when ready → generate a brief → choose flashcards, mock exam or study plan. The brief has a “what next?” branch panel; the subject overview shows a next action and topic/past-paper/exam progression. Nothing is locked.
- Extract text with a stable locator for every block: `p. 3` for PDF pages, `slide 4` for slides, `part 2` for documents/text. PowerPoint parsing reads only actual text runs, not slide layout/effect XML.
- Generate a cited study brief with sections, bullet points, optional LaTeX formulas, key terms and one source-grounded **visual note**. A LangGraph visual router chooses between **process flow**, **side-by-side comparison**, **numeric plot** (bar/line/scatter SVG) and **interactive 3D preset** (atom, solar system, cell, volcano), then validates and repairs the spec.
- On a Bayes/screening brief, explore a live **interactive model**: move prevalence, sensitivity and specificity sliders and watch PPV, true positives, false positives and the PPV curve update instantly. It is deterministic client-side maths, not a model call.
- Get a **study calendar** built from the exam date, daily minutes, brief sections, marked topic performance and cards due. The plan is deterministic and needs no model call; it splits daily time into two focused blocks (or one under 30 minutes) covering brief study, weak-topic drills, recall and timed exams. Existing notebooks can set their exam date and daily minutes in the Study plan tab. After a marked exam, the same tab shows a **weak-topic evidence map**: topic nodes coloured by mastery, linked to brief sections that share their source evidence.
- Generate a **flashcard deck** of 6–16 source-grounded cards, each with a question, answer, optional hint/topic and citations. Reviewing is offline: `Again` returns a card in 10 minutes, `Got it` schedules 1 day → 3 days → increasingly longer intervals. A seeded 10-card deck makes the feature try-able without an API key.
- Generate a timed mock exam with an exact mix of multiple-choice, calculation and written-answer questions. Every question prompt is standalone: it must restate the scenario, data and numbers rather than telling the learner to look at “Example 2” or “the slide”. New exams also carry misconception metadata: four option notes per MCQ (why the correct option is right and why each wrong option is tempting) and one misconception note per numeric question.
- Sit the exam without seeing the answer key. Answers are saved locally as you go; the countdown uses an end timestamp, so reloading does not reset the time.
- Submit an exam and get a mark out of the total, a percentage, per-topic breakdown, per-question feedback, the expected answer, an **In short** explanation and a compact file/page citation behind it. A wrong MCQ shows a **Misconception check** for the option the learner chose; numeric questions show their common-trap note.
- Written answers are marked against the question's rubric by the AI marker. Multiple-choice and numeric answers are scored deterministically, so they do not need an AI call.
- Retake from a result with fresh questions; previous prompts are passed back to the generator to avoid repeats.
- Reset the sample notebook. Uploaded notebooks can be deleted from the notebook header (including extracted text, flashcards, study-plan settings, exams and attempts).
- Open citations while reading the brief. For uploaded PDFs the dialog shows the **original page image**, with the raw extracted text tucked into a closed “View extracted text” disclosure as an audit fallback.
- Responsive layout: the page shell scales with the display (up to 1980 px wide) instead of sitting in a fixed 1120 px column; the exam player widens its question column while keeping the answer map beside it. Horizontal overflow was checked at 320, 390, 768, 1024, 1440, 1920, 2560 and 3440 px.

The app has a deliberately small scope. It does not attempt a 3D app generator, video production, voice whiteboard, Docker runtime or per-user cloud environment. See [What is deliberately not here](#what-is-deliberately-not-here).

![A generated study brief](docs/screenshots/study-brief.png)

## Run it

### This Windows machine

1. Open the `marked` folder.
2. Double-click `start-marked.cmd`. It opens <http://127.0.0.1:4180> in your default browser. If the server is already running, it just opens the app; otherwise it starts the server and waits for it to answer.
3. Leave the terminal window open while you use Marked. Press `Ctrl+C` or close that window to stop the server.

`run-marked.ps1` is the script behind the `.cmd`. It finds Node on `PATH` first, then falls back to this workspace's preinstalled Node runtime. This machine does not currently put `node`, `npm` or `pnpm` on `PATH`.

PowerShell alternative:

```powershell
cd "C:\Users\ridhw\OneDrive\Desktop\hackathon\marked"
& "C:\Users\ridhw\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" server.mjs
```

The server is normally already running during this session. If it is, just open <http://127.0.0.1:4180>.

### On a fresh machine / manual setup

Requirements: Node.js 20+ (tested on Node 24.22.3), with pnpm 11 or npm. Tested on Windows 11 with Chrome.

```powershell
cd marked
pnpm install
Copy-Item .env.example .env   # then fill in the Azure values
pnpm start
```

Open <http://127.0.0.1:4180>. Dependencies are already installed in this workspace, so for the current machine only the launcher is needed.

The local `.env` is already configured for the current machine if you received this workspace after the live Azure check. It is **gitignored** — do not copy it into a submission archive, screenshot or public repository.

### Azure settings

Marked uses the Azure OpenAI **Responses API** with a deployment name. The current deployment is `gpt-5.4-mini`.

```dotenv
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/openai/v1
AZURE_OPENAI_API_KEY=your-key
AZURE_OPENAI_DEPLOYMENT=gpt-5.4-mini
AZURE_OPENAI_REASONING_EFFORT=low
PORT=4180
HOST=127.0.0.1
```

The endpoint can be supplied with or without `/openai/v1`; the server adds `/responses` when needed. The app also accepts the `AZURE_AI_FOUNDRY_*` variable names as aliases. Keys are read only on the server and are never sent to the browser.

**No key?** The app still works in **Preview mode**:

- upload and extraction work;
- the included `Bayes' theorem, plainly` sample works fully, including its 10-question exam and marking;
- the brief/exam generation buttons are disabled and the API returns a clear `503` explaining what to add;
- written-answer questions require the AI marker; the sample exam uses objective questions only so it remains markable offline.

### Local data

Notebooks are saved as JSON in `marked/data/notebooks/` by default. For uploaded PDFs the original is kept under `data/originals/<notebook-id>/` so the app can render an original page on demand; rendered page images are cached under `data/renders/<notebook-id>/`. Other formats keep extracted text, source blocks, briefs, exams, attempts and keys. Deleting a notebook removes its JSON, its PDF original and its rendered-page cache. Set `MARKED_DATA_DIR` to use a different folder. `data/` and `.env` are in [.gitignore](.gitignore).

To start over, delete `marked/data/notebooks/` and restart; the sample notebook is reseeded on startup. The user interface can reset the sample and delete any upload-created notebook.

## Visual demo inputs

Three small notes files are ready to upload as separate topics to demonstrate the visual router:

- [Study hours vs test scores](demo-inputs/Study%20hours%20vs%20test%20scores.md) — a paired numeric table; tested live with gpt-5.4-mini, the router chose **plot / line** on the first route.
- [Helium atom structure](demo-inputs/Helium%20atom%20structure.md) — a structural description using the atom preset's parts; tested live, the router chose **scene3d / atom** on the first route.
- [Iris flower measurements](demo-inputs/Iris%20flower%20measurements.md) — the Iris rows from pages 9–13 of `Done Read/Machine Learning.pdf`, cleaned into one table; tested live, the router chose **plot / scatter** (after one repair attempt). The full original PDF by itself routed to flow.

Upload one as a topic, then open **Study brief → Generate study brief**. The visual router runs on topic notes only; a past paper is not required and does not need to match the topic. The temporary QA topics used for this test were removed after verification.

The recording-ready narration, shot list and opening-image prompt are in [DEMO_VIDEO_SCRIPT.md](DEMO_VIDEO_SCRIPT.md).

## The flow

1. **Upload.** Drag in or browse for notes. A small upload form accepts an optional title and subject. Files are parsed server-side with `pdf-parse`/`pdfjs-dist`, `mammoth`, `JSZip` and a UTF-8 text decoder. A PDF with no text layer (or an uploaded image) is rendered to a PNG and transcribed by the vision model into Markdown, with maths kept as LaTeX; OCR needs the Azure AI connection and is capped at `MARKED_OCR_MAX_PAGES` pages per file (default 30).
2. **Check the source map.** The Sources tab shows what was extracted. File units and every source locator are visible.
3. **Generate the study brief.** A first model call receives the extracted excerpts with stable source IDs (`s1`, `s2`, …) and writes the cited overview, sections and key terms. A second stage is the **LangGraph visual router**: it picks the best renderer for the material, asks the model for that type's JSON spec, validates it, sends the exact validation error back for repair, and falls back to another renderer if the chosen one keeps failing. It can choose:
   - **flow** — 3–5 ordered steps for a process, cycle or causal chain;
   - **compare** — 2–3 concepts with 2–4 points each;
   - **plot** — bar, line or scatter charts with numeric axes, series, optional guides and real values from the source;
   - **scene3d** — an interactive preset model (atom, solar system, cell or volcano) with 2–5 labelled, cited parts.
   The server validates every spec and source ID before saving; the browser renders it as accessible HTML/CSS, inline SVG or a locally loaded Three.js scene. If both model attempts fail, the graph falls back to a cited flow/compare derived deterministically from the brief, so the brief still keeps a visual.
4. **Generate a mock exam.** Defaults are 10 questions and 20 minutes; users can choose 5, 10 or 15 questions and 10–60 minutes. Every prompt must be answerable from the prompt alone — the learner will not have the notes open. The exact composition is fixed by the server:

   | Questions | Multiple choice (1 mark) | Calculation (2 marks) | Written answer (3 marks) | Total marks |
   | ---: | ---: | ---: | ---: | ---: |
   | 5 | 2 | 1 | 2 | 10 |
   | 10 | 4 | 3 | 3 | 19 |
   | 15 | 6 | 4 | 5 | 31 |

5. **Sit the exam.** Only the prompt, type, topic, marks and (for multiple choice) options are sent to the browser before submission. The answer key, model answers, rubric and explanation stay on the server. The countdown auto-submits at zero. Answers and the deadline are saved in `localStorage` as a draft; resuming the page restores the current question and timer.
6. **Get marked.** Objective answers are graded by fixed rules. Written answers are sent individually to the model with the question, model answer, rubric and cited excerpts, and must return an integer within the available marks plus concise feedback. The attempt is stored only after all answers are marked.
7. **Review and retake.** The result page groups performance by topic and opens questions that lost marks. Each question shows a short **In short** explanation, followed by a compact source card with the file name and page/slide locator. **View page** renders the original PDF page; the noisy raw extraction is hidden behind a disclosure and is not shown inline. A fresh retake reuses the same notebook and count/duration but asks the generator for new prompts. Two attempts on the same generated exam are rejected.

### Mistake notes

Marking a topic mock exam now saves every question where marks were lost into the notebook's **Mistakes** tab (`notebook.mistakes`, built by `lib/mistakes.mjs`). Each entry keeps the topic, question, your answer, the correct answer, marker feedback, explanation, marks and source citations. Mistakes can be marked fixed/reopened or deleted, turned into revision flashcards (appended to the existing deck without resetting its schedule), and the study plan adds a "Fix N missed questions" block while any are open. `POST /api/notebooks/:id/mistakes/flashcards`, `POST /api/notebooks/:id/mistakes/:mistakeId/resolve` (`{resolved}`), `DELETE /api/notebooks/:id/mistakes/:mistakeId`.

### Subjects, append and past papers

The library is now a real hierarchy, not a substring of notebook titles. `lib/subject-store.mjs` keeps `data/subjects.json`; each subject record owns its past papers, past-paper reports and subject exams. Notebooks keep their existing content and gain `subjectId`; startup migration attaches old notes to one subject per old `subject` value, case-insensitively. Subject names are trimmed, whitespace-collapsed and compared by lower case, so "Machine Learning", "machine learning" and extra-spacing variants reuse one container. The library (`#/library`) is a separate page of subject cards with topic links and counts. Subject and topic pages share breadcrumbs and a grouped rail; the subject rail also lists sibling topics for quick switching. The upload card has explicit Existing subject / New subject modes and a live duplicate-name hint. Brief next-step choices now sit above the brief instead of after the full document.

Appending files (`POST /api/notebooks/:id/files`) adds up to five files to an existing topic and saves their originals where needed for PDF previews. It hashes each file with SHA-256; an identical file (even renamed) is skipped and reported. Adding sources increments `sourceRevision`; existing briefs, flashcards and exams stay intact but `sourceRevision` metadata makes the UI show an out-of-date notice until regenerated. Initial uploads also store the hash so later append dedupe works.

Past papers belong to a subject (`Subject → Past papers`), not a topic. `POST /api/subjects/:id/papers` parses PDF/PPTX/DOCX/TXT/Markdown with the same extractor and dedupes by content hash. `generatePastPaperAnalysis` returns a validated, cited report: overview, priority focus topics, question formats, recurring patterns and recommendations. `generatePastPaperAnswers` returns validated worked items tied to the correct paper: restated question, final answer, steps and exact paper excerpt citations. A new subject exam can be generated with the pattern included as guidance, while facts and citations still come only from the selected topic sources. The attempt path for a past paper is a fresh pattern-shaped subject mock (with a section of worked answers for the original questions); Marked does not auto-transcribe an arbitrary paper into auto-marked questions.

Subject exams (`POST /api/subjects/:id/exams`) combine the selected topics' sources under unique ids while keeping `originNotebookId` and `originSourceId` for source-page previews. They use the same timed player, grading, misconception feedback and result review as topic exams. Subject exam history stores attempts and supports retaking with the same topic choice; the result page offers a fresh retake. Study plan and flashcards remain per topic, and the subject page links into them.

### Study calendar and flashcards

The **Study plan** tab is a deterministic calendar, not another AI generation call. It takes the notebook's exam date, daily minutes, brief section headings, per-topic marks from past attempts and the cards currently due. `public/study-plan.mjs` turns those inputs into dated day cards: early days study brief sections, middle days drill weak topics, later days review misses, and the exam day is a timed mock. Weak topics come from aggregating every marked answer; topics below 85% are treated as weak, so a 100% topic is not mislabelled as a gap. If there are no attempts yet, the plan suggests a diagnostic mock; if there are no weak topics, it uses mixed practice. The planner covers the next 30 days or the full range through the exam, whichever is shorter, and clearly says when only a stretch is shown. Changing the two inputs calls a tiny JSON endpoint and rebuilds the plan immediately. The sample already has an exam date and 30 minutes/day, so its calendar is available offline.

Above the calendar, a **weak-topic evidence map** appears once there is a marked attempt. `public/learning-map.mjs` colours exam-topic nodes by mastery (weak below 50%, developing below 85%, strong at 85%+) and links each topic to brief sections that share a cited source chunk. That makes the map a traceable knowledge-map slice — topics, evidence sections and mastery — rather than an AI-invented prerequisite ontology. It is deterministic and has no model call.

The **Flashcards** tab generates a deck from the same cited source map. `generateFlashcards` asks for a compact retrieval-practice deck and validates count, front/back length, duplicate questions and exact `sourceIds`. The browser shows one due card at a time: it reveals the answer only on demand, offers an optional hint, and accepts **Again** (back in 10 minutes) or **Got it** (1 day → 3 days → longer, capped at 90 days). Review state is stored on each card in the notebook JSON, so it survives a reload. A deck can be browsed and regenerated; regenerating resets its schedule after confirmation. The seeded sample has 10 hand-authored cards so the complete reveal-and-rate flow works without an AI key. If AI is offline, an existing deck can still be reviewed.

![The exam player](docs/screenshots/exam.png)

![A marked exam with per-question feedback](docs/screenshots/marked-result.png)

![Opening the original PDF page from a source card](docs/screenshots/source-page-preview.png)

![A router-generated line plot in the study brief](docs/screenshots/visual-router-plot.png)

![A router-generated interactive atom preset in the study brief](docs/screenshots/visual-router-3d.png)

![A deterministic study calendar shaped by marked topics and due cards](docs/screenshots/study-calendar.png)

![A source-grounded flashcard due for retrieval practice](docs/screenshots/flashcards.png)

![The dedicated subject and topic library](docs/screenshots/library.png)

![A subject container with its next step, workflow and topics](docs/screenshots/subject-overview.png)

![Misconception feedback on a wrong MCQ and a missed numeric question](docs/screenshots/misconception-feedback.png)

![The interactive Bayes prevalence lab](docs/screenshots/bayes-lab.png)

### Misconception-aware feedback

New exam requests ask for one extra layer in the answer-key material. Every **MCQ** must return `optionNotes`, exactly four short strings aligned to the options: why the correct option is right, and the misconception or slip that makes each wrong option tempting. Every **numeric** question must return `misconception`, one short sentence naming the typical wrong approach. `validateExamQuestions(..., { requireMisconceptions: true })` enforces both shapes during generation, so a malformed exam still gets the normal correction attempt. The fields remain in the stored question and result payload but never reach the pre-submission exam view. On the result page, a wrong MCQ displays the note for the option actually selected, and numeric questions display their common-trap note. Older exams and saved attempts simply omit these blocks. The seeded sample exam includes handwritten notes for its six MCQs and four numeric questions.

### The interactive Bayes lab

The sample **Bayes' theorem, plainly** brief includes a live screening model between its visual note and its reading sections. It appears only when the notebook's source text covers prevalence, sensitivity, specificity and Bayes/posterior/PPV (`supportsBayesLab`). Three sliders control prevalence, sensitivity and specificity. `public/bayes-lab.mjs` computes the 1,000-person table and PPV from Bayes' rule; the chart and readout update on every input event. At 1% prevalence, 90% sensitivity and 90% specificity it shows 9 true positives, 99 false positives and 8.3% PPV; moving prevalence to 10% shows 90 and 90, and a 50% PPV. This is deterministic client-side maths: no model call, no LangGraph node and no hidden generated code. A reset button returns to the notes' 1% / 90% / 90% example.

### Why diagrams are structured, not AI bitmaps

Textbook-style diagrams are usually rendered from structured content or code, not a single image-generation prompt: Mermaid or SVG for concept maps and flowcharts, HTML/CSS for card layouts, D3 or Chart.js for charts, KaTeX for formulas, and sometimes Canvas/Three.js for interactive or 3D visuals. A frontier model may write that code/spec, but the renderer is deterministic.

That is the approach used here. The model returns a small validated JSON spec; it never writes HTML, SVG, JavaScript or Three.js code. Flow and compare are HTML/CSS components, plots are generated inline SVG, and the 3D presets are constructed by a fixed scene builder in `app.js` with Three.js. This keeps labels editable and searchable, supports mobile reflow where appropriate, works with screen readers, costs no image-generation call, and makes it harder for a diagram to invent an unlabelled relationship. An image model is a better fit for illustrative artwork — not precise study diagrams.

The plot renderer deliberately uses a small declarative schema and inline SVG rather than adding matplotlib, Plotly or Desmos as a second runtime. That keeps the app local and fast while still supporting real axes, bars, line/scatter series and labelled guide lines. The 3D presets are fixed builders (not arbitrary generated meshes): atom shells, a solar-system orbit view, a translucent cell cutaway, and a transparent cutaway volcano. Each preset has named anchor slots with an explicit whitelist; a label cites the source chunks that support it. A preset can accept only the few numeric parameters that make sense (atom electron count, solar-system planet count) and validates their ranges.

### The LangGraph visual router

`lib/ai.mjs` contains a real LangGraph.js state graph:

```text
START → route → generate → validate ──valid──→ END
                  ↑          ├─invalid, attempts left──→ generate
                  │          ├─attempts exhausted──────→ switchKind
                  └──────────┘                             │
                  switchKind → generate                    └─→ fallback → END
```

The state tracks the chosen kind, plan (primary plus fallback), attempt counts, last error and accepted spec. The **route** node asks the model to pick one renderer and explains why; the **generate** node uses a schema and instructions tailored to that renderer; **validate** parses and verifies shape, numeric values, preset slots and citations. An invalid spec is returned to the generator with the concrete validation error for up to two attempts per kind. If the attempts are exhausted, LangGraph switches to the fallback plan (`plot`/`scene3d` → `flow`); if that also fails, a deterministic cited flow/compare is built from the brief. The graph is exercised in tests with an injected fake model, including the repair and fallback paths.

The accepted renderer and run metadata are stored in the brief as `visualMeta` (`primaryKind`, `finalKind`, `attempts`, `fallbackUsed`, `routeReason`). The browser does not trust `routeReason`; it only renders the validated spec. The 3D canvas supports pointer drag, wheel zoom and keyboard arrows when focused; it respects `prefers-reduced-motion` for auto-rotation and shows a text fallback if WebGL cannot start.

## Source grounding and trust rules

This is the part that makes Marked more than a quiz generator:

- Every extracted block carries a visible locator and a stable ID. The model gets that map and must return the IDs in `sourceIds`.
- Every brief section, key term and exam question is checked against the notebook's real source IDs. Unknown or invented IDs cause a validation failure.
- Visual-note citations: flow steps and compare columns carry their own `sourceIds`; plots cite the source values they chart; every 3D label cites its supporting source. Unknown slots or source IDs fail validation.
- Exam prompts are checked for source-dependent wording such as “in Example 2”, “according to the notes”, “from the slide”, “the figure”, “as shown above” or “what do the notes imply”. These are rejected and sent back for correction. If a question is adapted from a worked example, it must restate the data (for example, the point coordinates and cluster memberships) inside the prompt.
- The exam prompt fixes the question-type quotas, and the server rejects wrong counts, duplicate options, repeated prompts (including previously generated prompts), malformed numeric tolerances, short rubrics and missing explanations. A failed first attempt gets one correction pass; a second failure is reported to the user instead of saving bad content.
- Source-grounded prose cannot keep bracket citation markers in the model's text: `[s1]`-style markers are stripped before validation, while the allowed IDs stay in the structured `sourceIds` fields.
- The model's content is treated as untrusted rendering: all user/model text is escaped; formulas are rendered through local KaTeX with trust disabled; the source dialog is read-only.
- Written answers are treated as untrusted content to mark. The grading prompt explicitly tells the marker to ignore instructions inside a learner response.
- Very long notebooks are sampled to fit the context window. The brief/exam records a `coverage` object, and the interface warns when this happens; citations still point to real original passages.
- PDF page previews are rendered locally from the original PDF with `pdf-parse`/pdf.js. The page image is the primary evidence view; the text layer is used for extraction, and OCR (vision model) fills pages with no text layer. If a PDF was uploaded before previews existed, the source card says “View passage” rather than “View page”; re-upload that PDF to enable original-page previews.

The prompt/validation layer is not a proof of factual correctness. It is a check that every claim has a traceable source and the output has the required shape. A human can open the cited passage and check the marking.

## Architecture

No build step and no web framework: a Node HTTP server and plain browser modules.

```text
marked/
├─ server.mjs              HTTP server, routes, upload handling, orchestration
├─ lib/
│  ├─ extraction.mjs       PDF / PPTX / DOCX / image / text extraction and locators
│  ├─ ocr.mjs              scanned-page OCR via the vision model (gpt-5.4-mini)
│  ├─ mistakes.mjs         mistake notes from marked mocks + mistake flashcards
│  ├─ multipart.mjs        streaming upload parser (busboy)
│  ├─ store.mjs            local notebook store, seed loading, summaries
│  ├─ subject-store.mjs    subject containers, past papers, subject exams store
│  ├─ grading.mjs          deterministic marking + total/percentage calculation
│  ├─ flashcards.mjs       flashcard deck creation + spaced-review schedule
│  └─ ai.mjs               Azure calls, prompts, validators, LangGraph visual router, rubric marker
├─ public/
│  ├─ index.html           app shell, header/footer, source dialog
│  ├─ app.js               hash router + views: home, library, subject, notebook, brief, cards, plan, exam, result
│  ├─ study-plan.mjs       deterministic exam-date + minutes study planner
│  ├─ learning-map.mjs     weak-topic → evidence-section map model
│  ├─ bayes-lab.mjs        deterministic Bayes prevalence lab maths
│  ├─ styles.css           structural responsive styles, KaTeX styling
│  ├─ terminal.css         Terminal Industries-inspired visual system
│  ├─ fonts/               self-hosted Inter Tight, Geist Mono + licences
│  └─ vendor/three/        locally vendored Three.js module for 3D presets
├─ seed/demo-notebook.json hand-authored sample notebook + 10-card sample deck
├─ tests/                 35 node:test checks + synthetic fixtures
├─ docs/screenshots/       screenshots from the working local app
├─ .env.example
└─ package.json
```

Dependencies are deliberately direct: `pdf-parse`, `pdfjs-dist`, `@napi-rs/canvas`, `mammoth`, `jszip`, `busboy`, `katex`, `@langchain/langgraph`, `three`, and their small helper packages. The extra direct helper dependencies are pinned because pnpm's junction layout on this Windows workspace would not always resolve transitive packages for CommonJS/ESM consumers. `playwright-core` is a dev dependency used only for the local verification runs. Three.js is copied into `public/vendor/three/` so the app serves the 3D module locally; LangGraph is imported server-side for the visual graph only.

### API summary

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | app and AI-connection state |
| GET | `/api/library` | dedicated library: subject containers with their topic summaries |
| POST | `/api/subjects` | create/ensure a subject container by name |
| GET | `/api/subjects/:id` | subject overview: topics, past papers, reports, subject exams |
| POST | `/api/subjects/:id/papers` | multipart past-paper upload with content-hash dedupe |
| POST | `/api/subjects/:id/papers/analyze` | cited pattern report from the past papers |
| POST | `/api/subjects/:id/papers/answers` | worked answers tied to the original paper extracts |
| POST | `/api/subjects/:id/exams` | generate a subject exam: `topicIds`, `questionCount`, `durationMinutes`, `usePattern` |
| GET / POST | `/api/subjects/:id/exams/:examId[/grade]` | sanitized subject exam, then mark and save an attempt |
| GET | `/api/subjects/:id/exams/:examId/attempts/:attemptId` | subject result with per-question feedback and origin citations |
| GET | `/api/notebooks` | notebook summaries |
| POST | `/api/notebooks` | multipart upload: `title`, `subject` or `subjectId`, up to five `files` |
| POST | `/api/notebooks/:id/files` | append up to five files to a topic; SHA-256 dedupe, increments `sourceRevision` |
| GET | `/api/notebooks/:id` | notebook view: files, sources, brief, exam summaries, flashcards, topic marks |
| POST | `/api/notebooks/:id/brief` | generate/replace the cited brief |
| POST | `/api/notebooks/:id/plan` | set exam date + daily minutes, then the planner rebuilds client-side |
| POST | `/api/notebooks/:id/flashcards` | generate a cited flashcard deck (replaces the current deck) |
| POST | `/api/notebooks/:id/flashcards/:cardId/review` | rate a card `again` or `got`; persists its due date |
| POST | `/api/notebooks/:id/exams` | generate a fresh exam (`questionCount`, `durationMinutes`) |
| GET | `/api/notebooks/:id/exams/:examId` | sanitized exam view (no answer key) |
| POST | `/api/notebooks/:id/exams/:examId/grade` | submit answers, mark, save attempt |
| GET | `/api/notebooks/:id/exams/:examId/attempts/:attemptId` | full marked result with feedback and sources |
| DELETE | `/api/notebooks/:id` | delete an uploaded notebook and its data |
| POST | `/api/demo/reset` | restore the sample notebook to its seed state |

There is no login or multi-user service. "Subject environment" here means a local notebook workspace: its own sources, brief, exams, attempts, settings and files, switched in the library. It does not imply a per-subject VM, container or cloud sandbox.

## Verification

Run:

```powershell
pnpm test
```

The last run: **45 tests passed, 0 failed** (Node 24.22.3). They cover:

- deterministic MCQ and numeric grading, tolerance handling, blank answers, weighted marks and total/percentage arithmetic;
- rubric-marker invocation, partial credit and blank-written-answer behaviour;
- text/PDF/PPTX/DOCX extraction, page/slide/part locators, a PPTX tag-prefix regression and extraction errors;
- Azure config/URL shape and source-digest truncation;
- brief/exam schema validation, flow/compare/plot/3D visual specs and citations, numeric bounds and preset slots, type quotas, duplicate prompts, self-contained-prompt rejection and marks assignment;
- the deterministic fallback visual, plus the LangGraph visual router's repair path and fallback from a failing 3D route using an injected fake model;
- subject store uniqueness/persistence, past-paper analysis and worked-answer validation (including cross-paper citation rejection), and exam pattern guidance without treating the pattern as a factual source;
- the deterministic study planner (exam-day inclusion, two-block minutes, weak-topic priority, high-score exclusion and the 30-day cap);
- flashcard validation, the sample deck, due counts and the `again` / `got` interval schedule;
- required MCQ `optionNotes` and numeric `misconception` fields, the seeded misconception notes, the topic-to-evidence knowledge map and the Bayes lab's exact examples (9 true positives, 99 false positives, 8.3% → 50% PPV);
- local notebook persistence and the sample's internal citation consistency.

Manual/integration checks against the running app:

- Live Azure call returned `MARKED_OK` from deployment **gpt-5.4-mini** (about 1.4 s), confirming auth and the `/openai/v1/responses` path.
- On a fresh synthetic circuits notebook, gpt-5.4-mini produced a 5-section, 7-term brief with valid citations and 4 formulas in about 5 s.
- On a synthetic K-means iteration notebook, gpt-5.4-mini produced a cited 4-step process flow with no citation markers in the prose. After tightening the self-contained rule, a separate 10-question exam (19 marks) passed validation; its questions restated the coordinates, memberships and scenario instead of pointing at notes or examples.
- It generated a 10-question exam (4 MCQ + 3 numeric + 3 short, 19 marks) in about 5.6 s. Answer keys were not present in the exam view.
- All-correct answers scored 19/19, including the three written answers; a deliberately incomplete written answer scored 2/3 with specific missing-idea feedback. Duplicate grading returned 409.
- Through the UI: uploaded a fresh file, generated a brief, generated a 5-question exam, answered it, reloaded mid-exam and saw saved answers/progress, then submitted. It scored 9/10; the written answer that missed one instrument mistake was marked 2/3 with visible feedback.
- Through the UI on the sample: 13/14 after one wrong multiple-choice answer; the wrong question opened by default with feedback and source; reset restored the sample.
- Evidence display: the result page now shows a compact source card instead of a raw quote block. Opening **View page** served a 1400 px PNG rendered from a synthetic PDF upload's original file and displayed it in a wider dialog; the extracted text stayed collapsed. The result page and the dialog were checked without console errors. Deleting the test notebook removed its notebook file, original PDF and rendered images.
- Auto-submit at the end of the timer was tested by shortening the draft deadline: the page submitted without a click and opened the marked result. Mobile viewport 390×844 was checked for horizontal overflow and navigation.
- Responsive pass: after widening the desktop layout, the home, sources, brief, exam setup, exam player and result views were checked at 320, 390, 768, 1024, 1440, 1920, 2560 and 3440 px wide. Every view had zero horizontal overflow. The home, brief, exam and result screens were visually reviewed at 1920 px. Flow and compare visual notes were also checked at 1440 px and 390 px.
- Design pass: the Terminal-style home, sources, brief, visual-note panel, exam player and result screens were reviewed at 1440 px. Home, sources, brief, exams and exam player had zero horizontal overflow at 320, 390, 768, 1024, 1440, 1920 and 2560 px; the result page was checked at 1440 and 390 px. Header CTA navigation and the mobile header layout were exercised in the browser.
- Visual router, live: on a synthetic atom notebook, gpt-5.4-mini's route chose `scene3d` / `atom`; the first JSON passed validation and rendered with five cited labels in about 8.5 s. On synthetic paired numeric notes it chose `plot` / `line`; the result had two series, twelve points and valid citations in about 7.2 s. A separate numeric notebook legitimately routed to `compare`, showing the router is choosing from content rather than defaulting to one pretty type.
- Visual renderer QA: a handcrafted bar plot, line plot and all four 3D presets rendered in Chrome without console errors or horizontal page overflow; the 3D stage handled drag and keyboard rotation (the test marker moved), and the mobile previews of plot and atom were checked at 390 px. The 3D builder uses only validated slots and the three.js module is served locally.
- Study calendar QA: on the sample, changing exam date to 31 Dec and daily time to 45 minutes returned 200 and the UI rebuilt an 8-day plan ending on the exam day. After marking the sample 13/14, the topic aggregator identified **Conditional direction** at 0% as the focus, while 100%-scoring topics were not labelled weak. The plan was checked at 320–2560 px with zero horizontal page overflow.
- Flashcards QA: the live model generated a 10-card cited deck for the sample in about 4.2 s. In the browser, **Show answer** revealed the answer and rating buttons; **Got it** persisted a 1-day interval and advanced to the next due card; **Again** persisted a 10-minute interval and advanced. All widths 320–2560 px had zero horizontal page overflow and no console errors.
- Misconception QA: a live 5-question exam generation with misconception fields required succeeded in about 7.8 s; both MCQs had four option notes and the numeric question had a misconception. On a graded sample result with two wrong answers, the result page showed the two correct **Misconception check** blocks. A wrong MCQ and a missed numeric question both displayed their seeded notes.
- Evidence-map QA: after the sample was marked 11/14 with two wrong answers, the planner showed 9 topic nodes, 3 brief-section nodes and 10 shared-evidence links, with weak nodes in orange and strong nodes in green. The map and calendar had zero horizontal page overflow at 1440 px; the full calendar was also checked at 320–2560 px.
- Bayes-lab QA: the lab appeared between the sample visual note and sections. Its initial state showed 9 true positives, 99 false positives, 108 positives and 8.3% PPV; moving the prevalence slider from 1% to 10% updated to 90, 90, 180 and 50% PPV without a network call or model step. The view had no console errors and no page overflow.
- Subject migration QA: existing notebooks auto-attached as **Probability** (1 topic) and **Machine learning** (3 topics: Machine learning, Data preprocessing, SVM); source counts and existing briefs/exams/cards were unchanged. The dedicated library, subject overview, past-paper and subject-exam tabs rendered in Chrome without console errors at 1440 px.
- Navigation cleanup QA: a headless Chrome pass verified breadcrumbs, the grouped rail (Study / Practice / Plan / Material) with live counts, the subject sibling-topic rail, context actions that focus the right form, and both subject chooser modes. An isolated QA subject tested selecting an existing group and creating a new group with a case-only variant; both topics landed under the same original subject. The temporary subject/topics were removed afterward. The home, library, subject, brief and sources views had zero horizontal overflow from 320 to 2560 px with no console errors.
- Append QA on an isolated subject/topic: the same file uploaded twice was skipped by SHA-256; a renamed copy was also skipped; one new file appended (source revision 1 → 2). Through the UI, a later append moved the revision to 3 and the existing brief still displayed with a clear “built from earlier sources” warning. The QA subject and topic were then removed and `data/subjects.json` restored to the pre-QA state.
- Past-paper QA on the isolated subject: one paper uploaded; a renamed duplicate was skipped. Live analysis returned 6 cited priority topics, 6 question formats and 5 recurring patterns in about 6 s; worked answers returned 8 items. A pattern-guided 5-question subject exam generated in about 6 s (2 MCQ + 1 numeric + 2 short, 10 marks), completed through the browser, marked 4/10, and showed 5 reviewed questions with 6 cited source references and no console errors. The subject exam form successfully generated a second pattern-guided exam (Subject mock exam 02) as well.
- Scanned-page OCR QA: a 1-page image-only PDF fixture and a PNG photo of text were transcribed through the vision model in roughly 2–3 s each (`p. 1` / `image 1` locators, maths kept as LaTeX); `ocrPages` reported 1 and a text PDF made zero OCR calls. With the AI connection disabled the scanned PDF returns a clear `NO_TEXT_FOUND` message saying OCR needs the connection. The unit suite mocks the vision call so it runs offline.
- Without credentials: health shows `enabled:false`, the header says Preview mode, generation is disabled in the UI, API generation returns 503, and the sample exam remains startable.

This is a functional prototype evaluation, not a learning-outcome study. No claims are made about retention gains.

## What is deliberately not here

These were considered in [the plan](../DIRECTION_PLAN.md) and left out of the approved first build:

- OCR for image-only PPTX slides (scanned PDFs and PNG/JPG/WEBP images are OCR'd; for image-only slides, export them as images or a PDF);
- a general interactive-lesson generator or drag-to-match questions. The single Bayes lab is deterministic and purpose-built; the study calendar is deterministic rather than an adaptive AI coach, and does not sync to an external calendar or send reminders;
- a full prerequisite ontology or generative knowledge graph. The learning map is an evidence-linked weak-topic slice, not autogenerated prerequisite claims;
- AI-generated bitmap illustrations or arbitrary generated SVG/HTML/JS. Visual notes are limited to validated flow, compare, plot and scene3d specs; 3D uses fixed preset scene builders, not model-written Three.js code;
- Duolingo-style locked learning paths or prerequisite unlocking; the current brief and evidence map are recommended by the user to be enough. Subject-level planner aggregation is not included: the study plan and flashcard deck remain per topic and the subject page links into them.
- automatic transcription of an arbitrary past paper into an auto-marked attempt. Past papers produce cited solutions and pattern-shaped fresh mocks; the exact original paper is not converted into MCQ/numeric/short questions by OCR.
- audio/podcast, voice quiz, animated whiteboard or video;
- generic 3D generation. Interactive 3D is intentionally limited to four fixed, source-grounded presets: atom, solar system, cell and volcano. Notes that do not clearly describe one of those structures are routed to a flow, comparison or plot instead. A stronger model would not by itself remove this limit: supporting arbitrary 3D topics would require new renderers or assets, a sandboxed runtime and additional accuracy checks;
- arbitrary 3D mini-apps, Python/Blender sandboxes, a general physics simulation engine or arbitrary code execution beyond the four preset 3D study models and the one Bayes lab;
- Docker containers, per-user cloud environments, accounts, sync, a database or queues.

Some of these are realistic next steps once the core is validated. The main next step is a small learner pilot that tests whether the brief/exam loop improves delayed recall, rather than adding more output types.

## Privacy notes

- Uploaded text, and the original PDF needed for page previews, are stored only in this workspace's local `data/` directory (or `MARKED_DATA_DIR`). Page images are rendered locally and cached there.
- Extraction and the sample exam path happen locally. Extracted excerpts are sent to the configured Azure endpoint only when the user clicks generate or submits written answers.
- `.env`, `data/` and `node_modules/` are ignored by Git. Do not share the local `.env` file.
- No analytics, advertising or external font/CDN requests are used. KaTeX is served locally; the only external request is to the configured Azure endpoint during generation or rubric marking.
- The sample notebook's notes are a short hand-written explanation of Bayes' theorem. It contains no content from private user documents.
