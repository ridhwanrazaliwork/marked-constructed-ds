# Marked

## The exam is built from your notes. The marks come with receipts.

**ConstructEd 2026 — working submission draft**  
**Format:** App / Software Development  
**Themes:** Understand and Diagnose · Explain and Explore  
**Status:** working local prototype; live generation and marking verified with Azure `gpt-5.4-mini`.

## The short pitch

Most study tools help you reread your notes or answer a few practice questions. Marked does the fuller loop: upload your notes, get a cited study brief, sit a timed mock exam built only from those notes, and receive a real mark with feedback and the source passage behind every answer.

It is not a points-and-streaks game. It uses the familiar grammar of an exam: questions have marks, answers add up to a total, and a percentage means what it says.

## Design point of view

Marked deliberately avoids the default purple-gradient AI dashboard. Its visual system borrows the language of Terminal Industries' award-winning industrial editorial site: deep petrol ink on an off-white hairline grid, one high-voltage lime accent, tight wide grotesk type, tiny monospaced instrument labels, a floating glass nav, and full-bleed dark fields for the hero and method band. On the result page the mark itself becomes the large object; on the brief, the visual note is a dark data-card among the reading. That treatment makes the product feel like a considered study instrument, not a template.

## The problem

Turning notes into practice is slow. A learner has to decide what matters, invent questions, judge their own answers and then work out which parts of the notes they actually misunderstood. Generic quiz generators shorten that work, but often leave three gaps:

- the questions are loosely tied to the learner's material;
- a score tells you how many were right, not why marks were lost;
- a clean list of correct answers is not the same as feedback against a marking guide.

Understanding and diagnosing are especially difficult when a course rewards written explanations and calculations, not only recognition.

## What Marked does

A **subject is one container**. A subject can hold many topics; an exam can be built from one or several of those topics. A dedicated Library page shows the subject groups and their topics, while each subject has its own Overview, Past papers and Subject mock exams tabs. Existing notebooks were auto-attached by their old subject value; no notebook was deleted.

Navigation is explicit rather than hidden: subject and topic pages share breadcrumbs and a grouped rail (Study, Practice, Plan, Material), with sibling topics one click away. Primary actions sit at the top-right of the page they affect. The upload flow makes the user choose an existing subject or create a new one; subject names are compared ignoring letter case and whitespace, and the form says when an existing name will be reused.

1. **Create a topic and upload notes, slides or a document.** PDF, PPTX, DOCX, TXT and Markdown are accepted. Marked extracts the text and records where every block came from: a page number, slide number or document part. More files can be appended to an existing topic later; content hashes skip duplicates (even renamed copies) and the old brief/cards/exams are marked out of date rather than overwritten.
2. **Read a study brief.** The brief has an overview, short sections, bullets, optional rendered formulas, key terms and one source-grounded visual note. A LangGraph visual router chooses between a flow, side-by-side comparison, numeric plot or one of four interactive 3D presets (atom, solar system, cell, volcano). Every type is rendered from a validated structured spec, not an AI-generated picture or model-written code. A Bayes/screening brief also includes an interactive lab: move prevalence, sensitivity and specificity sliders and see PPV, true positives, false positives and a live PPV curve update.
3. **Review with flashcards.** Generate 6–16 source-grounded cards, each with a question, answer, optional hint/topic and citation. Reveal the answer only when ready; rate **Again** (back in 10 minutes) or **Got it** (1 day → 3 days → longer). Due state and intervals live on each card in the notebook.
4. **Follow a study calendar.** Enter the exam date and daily minutes. A deterministic planner uses the brief sections, weak topics from marked answers and cards due to build dated day cards: study, drill, recall, review and an exam-day mock. The calendar needs no separate AI call; changing the inputs rebuilds it.
5. **Generate a mock exam.** The learner chooses 5, 10 or 15 questions and a time limit. The server fixes the question mix (multiple choice, calculation, short written answer) so an exam is not just recall. Every question must stand alone: if it adapts a worked example, it restates the coordinates, memberships, conditions and numbers instead of telling the learner to look at "Example 2" or "the notes".
6. **Sit it under exam conditions.** The player shows the prompt, topic and mark value but withholds answer keys, model answers, rubrics and explanations. The learner has no notes, so prompts never point back at them. The countdown auto-submits at zero. Answers and the timer persist across a reload.
7. **Get marked.** Multiple-choice and calculation answers are scored automatically. Written answers are marked against a rubric by the model, with partial credit. The result page shows total marks, percentage, time used, weak topics, the learner's answer, the expected answer, marker feedback and a short **In short** explanation. New exam answer keys also carry misconception notes: a wrong MCQ shows why the selected option is tempting, and numeric questions show their common-trap note. Each question ends with a compact file/page source card. **View page** opens the original PDF page; raw extracted text sits behind a disclosure as an audit fallback instead of being shown as a garbled quote block.
8. **Retake with fresh questions.** A fresh exam is generated from the same notebook while avoiding previous prompts.

Scanned PDFs and photos of notes or papers are OCR'd page by page with the vision model (gpt-5.4-mini) into Markdown with LaTeX maths; OCR needs the AI connection and is capped per file.

Every question that loses marks in a topic mock is saved automatically as a **mistake note** (your answer, correct answer, feedback, source), with a Mistakes tab for open/fixed items and one-click flashcards from mistakes; the study plan adds a review block while misses are open. Past papers live under the subject, separately from topic notes. Marked extracts a cited **pattern report** (focus topics, question formats, recurring patterns, what to do next), writes **worked answers** for the original questions, and can bias a fresh subject mock toward the pattern. A past-paper attempt is that fresh pattern-shaped mock; the raw paper is not automatically transcribed into auto-marked questions. The subject exam form picks any mix of topics and uses the same timed player, marking, misconception feedback and result review as a topic exam.

The included sample notebook, *Bayes' theorem, plainly*, includes a brief, a 10-card flashcard deck and an exam so someone can use the complete review-and-marking loop before connecting an API key. Uploads are parsed even when no AI key is present; generation is disabled with an explicit explanation rather than silently failing.

## Why this is a useful study loop

**It separates preparation from performance.** The brief is for study. Once the exam starts, answer keys and explanations are not sent to the browser. The learner has to produce an answer rather than recognise one.

**It treats the mark as information.** A mark is only useful if it points to something. Marked breaks it down by topic, shows which question lost marks, and opens the marking model's feedback next to the expected answer and source. A learner can disagree with the marker and check the evidence.

**It keeps the source visible.** Uploading a 30-slide deck is not the end of the work. Every generated brief section and question must cite a real source ID from that notebook. The server rejects invented IDs, wrong question counts, missing rubrics or repeated prompts before anything is saved.

**It gives the notes a visual anchor without inventing an image.** The brief's prose and the visual are generated in separate steps. A LangGraph router chooses the format that fits the material, then a type-specific prompt asks for a small JSON spec. Flow and comparison render as HTML/CSS, plots as inline SVG, and the 3D presets as Three.js scenes built from a fixed library of shapes. Every step, column, plot and 3D label carries citations. The browser never receives arbitrary generated HTML/JS, and the model cannot draw an unstated connection because the spec is validated against the notebook's real sources.

**The feedback loop is short.** The time between “my notes are messy” and “I have a marked paper that shows what I cannot yet do” is the length of a class break. A fresh retake uses new prompts, so the next attempt is another sample of the skill rather than a memorised answer sheet.

## How it works

### Source map first

PDF extraction uses `pdf-parse` with `pdfjs-dist` and returns per-page text. PowerPoint text is read from the slide XML, DOCX through `mammoth`, and text/Markdown through a UTF-8 decoder. Each block is stored as a source with a stable ID and a human-readable locator (`p. 3`, `slide 4`, `part 2`). The learner can inspect all extracted text before generating anything.

### Bounded generation, with a visual repair loop

The brief prose and the exam are separate requests. The server passes the model a source digest where every excerpt is labelled with its source ID, plus explicit JSON shape rules. The exam request specifies exact type quotas, equivalent marks, the previously used prompts, and two prerequisites: every question must be answerable from its cited excerpt, and every prompt must be self-contained because the learner will not have the notes while answering.

After the brief prose is written, a LangGraph state graph runs: route → generate → validate. The routing node chooses `flow`, `compare`, `plot` or `scene3d`; the generator gets that type's schema; validation checks shape, numeric values, preset slots and source IDs. A failed spec goes back to the generator with the exact validation error for one repair attempt. If both attempts fail, the plan demotes `plot`/`scene3d` to `flow`; if that also fails, Marked builds a deterministic cited flow or comparison from the brief's own sections, so the brief still has a usable visual. The chosen kind, attempts and route reason are stored as `visualMeta`.

For exam questions, the response is parsed and validated. If it fails — wrong number of questions, a missing citation, a duplicate prompt, an invalid rubric, or a prompt that refers to "the notes", "the slide", "Example 2" or a figure — the model gets one correction attempt with the validation error. If it fails again, Marked shows an error; it does not store or present an invalid exam. This rule came from a real generated-item failure: a K-means question once asked about "the new Cluster 1 after the reassignment shown" in an example on a slide, which is impossible to answer once the notes are away. The fixed prompt and validator now require the coordinates and memberships to be restated inside the prompt.

### Objective marks and rubric marks

Multiple choice is graded by option index. Numeric answers allow reasonable formatting (commas, units, unicode minus) and the tolerance stored with the question. Written answers are sent one at a time to the marker with the model answer, rubric, explanation and cited source excerpts. The marker returns an integer within the available marks and short feedback. Blank answers score zero without calling the model. PPTX text extraction reads only actual DrawingML text runs, so slide layout metadata no longer leaks into the quoted source passage.

An attempt is stored only after all its answers are marked. A second submit for the same exam is refused. The marking is intentionally transparent: objective questions are deterministic, and written feedback is shown next to the rubric-based model answer.

### Subject containers and local workspaces

A subject is one group container. It owns past papers, reports and subject-level exams, and links several topic notebooks. Each topic keeps its own sources, brief, flashcards, plan, exams, attempts and settings. `data/subjects.json` is the local subject store; startup migration adds `subjectId` to existing notebooks from their old `subject` value (case-insensitive). The Library switches between subjects; the subject page switches between its tabs and topics. Everything is stored locally; there is no account, container farm or always-on per-user cloud environment.

The app uses a small Node HTTP server, plain browser modules and a local JSON store. There is no build step, database, message queue or web framework. KaTeX, Three.js and the fonts are served locally. Azure OpenAI's Responses API is called only when generating or marking written answers.

### Diagnostic feedback and the learning map

During exam generation the answer key now includes `optionNotes` for every MCQ — four notes aligned with the options, explaining the correct choice and the misconception behind each distractor — and a `misconception` sentence for every numeric question. The validator requires these fields for new exams and returns the precise error for a repair attempt if they are absent or malformed. Only the public question is sent before submission; the notes are used after marking.

The Study plan tab turns marked exam topics into a small knowledge-map slice. Topic nodes are coloured by mastery; brief-section nodes are connected to topics when they share a cited source chunk. It is deterministic from the topic marks, the brief and the topic's `sourceIds`. It is an evidence-linked weak-topic map, not an invented prerequisite ontology; that boundary is deliberate.

The interactive Bayes lab is a deterministic simulation, not an image or a model answer. With the sample's 1,000-person model, the default 1% prevalence, 90% sensitivity and 90% specificity give 9 true positives and 99 false positives, so PPV is 8.3%. Moving prevalence to 10% gives 90 true positives and 90 false positives, so PPV reaches 50%. The slider updates the numbers, the copy and the SVG curve in place.

### Append and past-paper pipeline

Appending reads the new files with the same extractor, keeps the old sources, adds source IDs after the existing maximum and stores a SHA-256 for each file. A file whose hash already appears in the topic is skipped; the response reports added and skipped files. `sourceRevision` increments only when files are really added, and brief/flashcards/exam metadata carry the revision they came from so the UI can show a stale warning.

Past-paper analysis is validated before it is stored: every focus item, question format and recurring pattern must cite a real source id from the paper digest. Worked answers must cite a source from the same paper as their `paperId`, and include a restated question, answer and optional working steps. Subject exams combine selected topics' sources under fresh ids, keep `originNotebookId`/`originSourceId` for page previews, and persist attempts with the original selected topic ids for a fresh retake.

## What was verified

The changes were tested against the real deployment, not only mocked JSON.

- **Automated tests:** 45 passing checks cover grading arithmetic, weighted marks, blank answers, numeric tolerance, extraction across all four format families (including a PPTX tag-prefix regression), citation/shape validation, flow/compare/plot/3D visual validation, the deterministic fallback and the LangGraph repair/fallback paths, subject-store uniqueness/persistence, past-paper analysis and worked-answer validation with cross-paper rejection, exam pattern guidance, the study planner, flashcard scheduling and validation, required misconception fields, the weak-topic evidence map, the Bayes lab's exact examples, question quotas, self-contained-prompt rejection, duplicate-prompt rejection, source-digest truncation, local storage round-trips, sample consistency, OCR extraction and mistake-note logic.
- **Live Azure:** a connection check returned `MARKED_OK` from deployment `gpt-5.4-mini` in about 1.4 seconds.
- **Live generation:** from a synthetic electric-circuits notebook, the model produced a five-section brief with valid citations and formulas, then a 10-question exam (4 multiple choice, 3 numeric, 3 written; 19 marks) in about six seconds.
- **Visual notes and standalone questions:** a K-means iteration notebook produced a cited 4-step visual flow and, after tightening the validator, a 10-question exam whose prompts restated the point coordinates and cluster memberships from the source. A test containing "in these notes", "according to the notes" or "in Example 2" is rejected before it can reach the player.
- **Live visual routing:** on synthetic atom notes, the model's first route picked `scene3d` / `atom` and passed validation with five cited labels in about 8.5 seconds. On a six-row hours-versus-score table, it chose `plot` / `line`; the generated chart had two series and twelve points in about 7.2 seconds. A third numeric notebook legitimately chose `compare`, showing the router is making content-based choices.
- **Visual renderer QA:** a bar plot, a line plot and all four 3D presets (atom, solar system, cell, volcano) rendered in Chrome without console errors or horizontal page overflow. The 3D view responded to drag and keyboard rotation; the mobile previews of the plot and atom were checked at 390 px. The 3D graph uses only validated preset slots and never executes model-written Three.js.
- **Study calendar QA:** changing the sample's exam date and daily time rebuilt an 8-day plan ending on the exam day. After marking the sample 13/14, the planner identified the 0% topic as the focus and did not label 100% topics as weak. The calendar was checked from 320–2560 px wide with zero horizontal overflow.
- **Flashcards QA:** the live model generated a 10-card cited deck for the sample in about 4.2 seconds. In the browser, Show answer revealed the answer; Got it saved a 1-day interval and advanced; Again saved a 10-minute interval and advanced. The flashcard view had zero horizontal overflow from 320–2560 px and no console errors.
- **Misconception QA:** a live 5-question exam generated with misconception fields required succeeded in about 7.8 seconds; both MCQs had four option notes and the numeric question had a misconception. A marked sample with two wrong answers displayed the corresponding two **Misconception check** blocks.
- **Knowledge-map and lab QA:** after marking the sample 11/14, the map showed 9 topic nodes, 3 brief-section nodes and 10 shared-evidence links with mastery colours. The interactive lab started at 9 true positives, 99 false positives and 8.3% PPV; moving prevalence to 10% updated to 90, 90 and 50% PPV without any network call.
- **Subject and append QA:** migration auto-attached the existing notebooks to Probability (1 topic) and Machine learning (3 topics) without changing their content. An isolated QA topic received an identical re-upload and a renamed copy; both were skipped by SHA-256. A fresh file appended (revision 1 → 2), and a later UI append (revision → 3) left the existing brief visible with an out-of-date warning. The QA data was then removed.
- **Navigation QA:** the grouped topic rail, subject sibling-topic rail, breadcrumbs and top-right actions were exercised in Chrome. Existing-subject selection and new-subject creation with a case-only duplicate name both created topics under the same original subject; names are matched case-insensitively. The chooser, rail and next-step brief panel had zero horizontal overflow at 320–2560 px with no console errors. The isolated QA subject/topics were then removed.
- **Past-paper and subject-exam QA:** on the isolated subject, a live past-paper upload produced 6 cited focus topics, 6 formats, 5 recurring patterns in about 6 seconds; worked answers produced 8 items. A pattern-guided 5-question subject exam generated in about 6 seconds, was completed through the browser, scored 4/10, and showed 5 reviewed questions with 6 cited source references and no console errors. A second pattern-guided exam generated through the subject form also opened correctly.
- **Live marking:** all-correct answers scored 19/19. A deliberately incomplete written answer scored 2/3 with feedback naming the missing idea. A duplicate grade request returned 409.
- **Browser flow:** through the actual interface we uploaded notes, generated a brief and a fresh five-question exam, answered it, reloaded mid-exam and recovered answers and timer, submitted, and saw a 9/10 result with 2/3 written feedback. The wrong/partial question opened with the expected answer, marker note and source excerpt.
- **Demo flow:** the sample exam scored 13/14 after one wrong choice; the wrong question opened by default. Reset restored the original state. A shortened timer triggered auto-submit without a click.
- **Responsive layout:** the page shell scales up to 1980 px on widescreen displays instead of staying in a fixed 1120 px column. Every main view was checked from 320 to 3440 px wide with no horizontal overflow, and the 1920 px desktop screens were visually reviewed.
- **Preview mode:** with credentials removed, the sample remains usable, generation is disabled in the UI, and the API returns an explicit 503 message.

These checks show that the product loop and marking plumbing work. They do not establish that the product improves long-term learning.

## Limits and honest next steps

The prototype remains deliberately focused. Visual notes are limited to the validated flow, compare, plot and 3D-preset schemas; there is no arbitrary AI-generated SVG/HTML/JS, image generation, drag-to-match questions, audio/video, arbitrary 3D scenes or a code-execution sandbox. Interactive 3D specifically covers only the atom, solar system, cell and volcano presets; it is not generic 3D generation. A stronger model would not by itself broaden that coverage—new renderers, assets, runtime isolation and accuracy checks would also be required. Duolingo-style locked paths and prerequisite unlocking were explicitly deferred; the brief and evidence map are the study structure. The study calendar and flashcard deck remain per topic rather than aggregated into one subject plan. Past papers produce worked answers and a fresh pattern-shaped subject mock; there is no automatic transcription of an arbitrary original paper into an auto-marked attempt. The study calendar is deterministic and does not sync with an external calendar or send reminders. The flashcard scheduler is intentionally simple, the learning map is evidence-linked rather than a complete prerequisite ontology, and the renderer is not a physics simulation engine. The Bayes lab is one deterministic model, not a general simulation engine. These limits are intentional: the core promise is a reliable, cited study loop.

Every model-generated question still deserves checking against its cited source. The right next evaluation is a small learner pilot with a delayed retention check: compare first-attempt accuracy and the number of topics recovering marks after feedback with and without the marked-exam loop. A second useful step is human review of generated questions to identify systematic weaknesses before adding more output types. Only after that would I consider per-question generated visuals or a larger agentic orchestrator.

## Built with

Node.js 24 · vanilla JavaScript/CSS · a custom HTTP server · `pdf-parse` / `pdfjs-dist` · `mammoth` · `JSZip` · `busboy` · local KaTeX · LangGraph.js · Three.js · Azure OpenAI Responses API (`gpt-5.4-mini`) · `node:test`.

## AI disclosure

An AI coding assistant helped write the application, test fixtures, documentation and verification scripts. The running app uses Azure `gpt-5.4-mini` to generate briefs/questions and to mark written answers from a rubric. The sample notebook is a small hand-authored explanation of Bayes' theorem prepared for offline demonstration. No private learner data was used in the sample.

---

**Working title:** Marked.  
**Repository folder:** `marked/`  
**Local URL while running:** <http://127.0.0.1:4180>
