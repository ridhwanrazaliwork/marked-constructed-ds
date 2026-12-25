# Marked — demo video script

Target runtime: **4:30–5:00**. ConstructEd 2026 states there is no minimum or maximum video length; this length is a recommendation for keeping a judge's attention while covering the full product.

Use **16:9, 1920×1080** if possible. Record the browser at 1440×900, 100% zoom, bookmarks bar hidden. Keep the cursor visible and leave a short beat after each click.

## Handoff for Codex / next editor

Repository: `marked/` (branch `main`, clean at commit `16efe4d`). The app runs locally through `start-marked.cmd` at `http://127.0.0.1:4180`.

**Already in the repo**

- This file: full 4:50 script, timestamps, voiceover, screen actions, preparation checklist and feature coverage checklist.
- `demo-video/layout-preview.png` — approved-looking 1920×1080 reference for the split-screen edit.
- `demo-video/layout-preview.html` — source for that frame; it uses the real brief screenshot and the app's self-hosted fonts. Re-render with headless Chrome at 1920×1080.
- `demo-inputs/Iris flower measurements.md` — tested plot input (router chose `plot / scatter`).
- `demo-inputs/Helium atom structure.md` — tested 3D input (router chose `scene3d / atom`).
- `demo-inputs/Study hours vs test scores.md` — tested line-chart input (router chose `plot / line`).
- `docs/screenshots/` — current screenshots of home, library, subject overview, study brief and other screens.
- `DEMO_VIDEO_SCRIPT.md` references the working features; `SUBMISSION_DRAFT.md` has the product narrative and verified claims.

**Not produced yet — these are the handoff inputs**

- Raw screen recording (`*.mp4`/`*.mkv`). None exists in the repo yet. Prefer one clean 16:9 capture with the mouse cursor, or separate clips per script section. Put it in `demo-video/raw/` when available.
- Voiceover recording (`*.wav`/`*.mp3`). None exists yet. Record from the Voiceover paragraphs in this file; if not recorded, the editor should ask before substituting TTS.
- Pain-point opening image. Not generated yet. Use the image prompt in this file and save as `demo-video/pain-point.png` (or another suitable extension).
- Optional background music. Not provided. Keep it low or omit it.

**Local tools**

- ffmpeg/ffprobe are **not on PATH**. Use:
  `C:\Users\ridhw\OneDrive\Dokumen\deepseek-harness\default-workspace\.tools\ffmpeg\ffmpeg-master-latest-win64-gpl\bin\ffmpeg.exe`
  and `ffprobe.exe` in the same folder.
- Node: `C:\Users\ridhw\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`.
- Python with Pillow and numpy (if needed): `C:\Users\ridhw\miniconda3\python.exe`.
- Headless Chrome was used to render the layout preview. `playwright-core` is already installed in `marked/node_modules`.

**Expected final output**

- `demo-video/marked-demo.mp4` — 1920×1080, H.264 video, AAC audio, 16:9.
- Follow the split-screen look in `demo-video/layout-preview.png`: dark left copy panel (~35%) and the actual Marked screen capture on the right (~65%). Use the left-panel copy examples in the next section at section boundaries.
- Use the voiceover timestamps below as the edit spine. Speed up or cut AI wait states; do not fake UI in the right pane.
- Do not copy footage or graphics from the reference video. Only recreate the left-text / right-demo edit style in Marked's own visual language.

## Edit style: writing on the left, demo on the right

Use a split-screen tutorial edit in Marked's own visual language. The look-dev frame is [demo-video/layout-preview.png](demo-video/layout-preview.png).

- Left ~35%: dark petrol panel with a small section label, a short bold statement and one supporting line. Keep it to 3–10 words for the headline so it reads in two or three lines.
- Right ~65%: the actual screen recording in a lightly framed off-white pane. Zoom or crop toward whatever the voiceover is describing; never replace app footage with a fake mock UI.
- Change the left panel at section boundaries, not on every click. Use hard cuts or a short crossfade.
- Recommended left-panel copy:
  - `02 / STUDY BRIEF` — **Every claim points back to a source.**
  - `03 / VISUAL ROUTER` — **Flow. Chart. Comparison. 3D.**
  - `04 / MOCK EXAM` — **A mark with the evidence behind it.**
  - `05 / MISTAKES` — **Turn misses into the next revision block.**
- Keep motion restrained: simple push-ins, gentle cursor-circle highlights and speed-ups over loading states. No zoom punches or fast transitions.

## Before recording — preparation

Do these ahead of time so the recording does not contain long AI waits:

1. Start Marked with `start-marked.cmd`; confirm the **AI connected** pill is visible.
2. In the sample **Probability → Bayes' theorem, plainly** topic, reset the sample if it has old attempts.
3. Under **Machine learning**, upload `demo-inputs/Iris flower measurements.md` as a topic and generate its study brief. It should show a scatter plot. This is the plot demo.
4. In a separate demo subject, upload `demo-inputs/Helium atom structure.md`, generate its brief, and confirm the interactive atom. This is the 3D demo.
5. Upload a past paper to **Machine learning → Past papers** and run both **Analyze pattern** and **Write worked answers**. Use a paper you are allowed to show publicly.
6. Generate a fresh 5-question topic mock for the sample Probability topic so the exam player is ready. During recording, answer at least one question incorrectly so the result and mistake note are visible.
7. If public recording is a concern, use only the sample and `demo-inputs/` files; do not open personal notebooks on camera.
8. Optional: pre-record two short clips with the brief scrolled to the plot and the atom so you can cut to them without waiting.

AI calls were about 5–12 seconds in local testing. A cut or a 2× speed-up over the loading state is preferable to leaving the full wait in the video.

## Opening image — pain point

Use this as a still behind the first voiceover. Slow push-in; no video needed.

**Image prompt**

> 16:9 editorial illustration for a study app. A student's desk late at night, buried in scattered printed notes, highlighted slides, sticky notes, open browser tabs and three overlapping exam dates on a wall. The student is not visible; the empty chair and cluttered desk carry the scene. Flat 2D editorial vector illustration with fine grain and thin ink lines. Deep petrol green (#052424), warm off-white paper (#f3f5ed), grey-green shadows, one small electric-lime (#abff02) accent on a highlighter and a clock. Calm, intelligent, slightly satirical mood, not chaotic slapstick. No readable words, no logos, no UI screenshots, no photo, no 3D render, no purple gradients. Leave the left third mostly dark and uncluttered for a title overlay.

**Overlay text (optional):** `Rereading isn't practice.`

## Timeline and script

### 0:00–0:22 — Pain point

**Visual:** opening image, slow push-in. Then a hard cut to the Marked home page.

**Voiceover:**

> Rereading notes feels like studying. But an exam asks you to recall, apply and explain — without the notes in front of you. To practise, you still have to decide what matters, write questions, mark yourself, and work out where your reasoning went wrong.

### 0:22–0:42 — What Marked is

**Visual:** home hero, then Library (`Your subjects`).

**Voiceover:**

> This is Marked. It turns your own material into a cited study brief, flashcards and a marked mock exam — and shows the source behind every mark.

### 0:42–1:15 — Subject, topic, upload and sources

**Visual actions:**

1. Library → **Machine learning**.
2. Point to the subject rail, topics and the workflow strip.
3. Click **Add a topic**.
4. Show the subject chooser: Existing subject is selected; briefly switch to New subject and back. The selected subject stays Machine learning.
5. Choose `Iris flower measurements.md`, title it `Iris flower measurements`, click **Add topic**.
6. On the Sources page, scroll the file/source list and point at the **Add files** action.

**Voiceover:**

> Each subject groups its topics, past papers and subject-level exams. Upload notes from PDFs, slides, documents, text or images; scanned pages are transcribed page by page. You can append files later. Identical files are skipped by content hash, and old study material is marked for refresh instead of being silently replaced. Every source keeps a page, slide or section locator.

### 1:15–2:00 — Study brief and visual router

**Visual actions:**

1. Open **Study brief** and click **Generate study brief** (cut over the wait if necessary).
2. Scroll through the cited overview, sections and key terms.
3. Open one citation to show the source dialog; for a PDF, show the original page preview.
4. Scroll to the visual note: **Iris petal length vs. petal width** scatter plot.
5. Cut to the helium topic brief; show the interactive 3D atom, rotate it once.
6. Optional quick cut to a flow visual from the SVM/Data preprocessing topic.

**Voiceover:**

> Generate the Study brief. Every section, formula and key term cites a source chunk. For PDFs, the citation opens the original page. A LangGraph visual router chooses the visual note: a process flow, a comparison, a numeric chart or an interactive 3D preset. For the Iris table it chose a scatter plot; for the helium notes it chose a 3D atom. The chosen visual is validated against the source before it is rendered; malformed output is repaired or safely downgraded.

### 2:00–2:22 — Interactive Bayes lab

**Visual:** open **Probability → Bayes' theorem, plainly → Study brief** and scroll to the live model. Move prevalence from **1% to 10%**; show 8.3% become 50%. Do not move the sensitivity/specificity sliders.

**Voiceover:**

> Some topics get a live model too. In this probability sample, moving prevalence from one percent to ten percent changes positive predictive value from eight point three percent to fifty percent — instantly, with no model call.

### 2:22–2:45 — Flashcards

**Visual:** side rail → **Flashcards** → **Show answer** on the first due card. Do not rate it if the deck state needs to stay intact for later; otherwise rate one card.

**Voiceover:**

> Flashcards are generated from the same sources, with an optional hint, a topic and a citation. Reveal the answer when ready. Again brings the card back in ten minutes; Got it moves it through one-day, three-day and longer intervals.

### 2:45–3:12 — Past papers

**Visual:** **Machine learning → Past papers**. Scroll the Pattern summary cards, then open one worked answer. End on **Build an exam from this pattern**.

**Voiceover:**

> Past papers live at the subject level. Marked extracts the pattern: priority topics, question formats, recurring traps and recommended next steps. It also writes worked answers with steps for the original questions. You can then use that pattern to shape a fresh subject mock.

### 3:12–3:55 — Exams and marking

**Visual actions:**

1. Open **Machine learning → Subject exams**.
2. Tick two topics; choose 10 questions and a time limit; tick **Use past-paper pattern**; click **Generate subject exam**.
3. Cut to the generated subject exam player: show the timer, question map and that no answer key is visible.
4. Cut to the sample Probability topic exam. Answer it, submit, and show the marked result.
5. Open the question with a wrong answer; show **Misconception check**, the expected answer, explanation and source chips.

**Voiceover:**

> Subject mock exams combine any topics under one subject, with an optional past-paper pattern. During the exam the answer key is hidden and answers save as you go. Multiple-choice and calculation questions are scored deterministically; written answers are marked against a rubric, with partial credit. The result shows the mark, topic breakdown, feedback, expected answer, explanation and source. A wrong option gets a misconception note for that exact choice. Retakes use fresh questions instead of repeating the same prompts.

### 3:55–4:27 — Mistakes, learning map and study plan

**Visual actions:**

1. From the sample Probability topic, open **Mistakes**. Open the new mistake note; point at your answer, correct answer, feedback and source.
2. Optionally click **Make flashcards from mistakes**.
3. Open **Study plan**. Scroll the weak-topic evidence map, then the dated study calendar.

**Voiceover:**

> Every missed topic-exam question becomes a mistake note with your answer, the correct answer, feedback and its source. Mark it fixed, or turn open mistakes into extra flashcards. In Study plan, the weak-topic map links marked topics to the brief sections that support them, and the calendar turns your exam date, daily minutes, due cards and weak topics into a day-by-day schedule.

### 4:27–4:50 — Close

**Visual:** cut back to the Library or a clean Marked title card.

**Voiceover:**

> Marked is a local-first prototype. There is no account, the sample works without an API key, and generation and rubric marking use Azure OpenAI. It is not a claim that it improves long-term learning yet; the next step is a small learner evaluation. But the loop is here: your notes in, a marked exam out, with evidence for every mark.

**End card:**

```text
Marked
Notes in. Marks out.
github.com/ridhwanrazaliwork/marked-constructed-ds
```

## Feature coverage check

- [x] Subject → topic hierarchy and dedicated Library
- [x] Breadcrumb/grouped rail navigation and subject chooser
- [x] Multiple upload formats, scanned-page OCR and append dedupe
- [x] Source locators and original-page preview
- [x] Cited study brief, formulas, key terms and visual note
- [x] LangGraph router: flow, compare, plot and interactive 3D
- [x] Validation, repair and fallback for generated visuals
- [x] Bayes interactive model
- [x] Flashcards and spaced review
- [x] Subject-level past papers, pattern report, worked answers and pattern-shaped exam
- [x] Subject exam across multiple topics
- [x] Timed exam player, saved answers and hidden answer key
- [x] Objective scoring, rubric-based written marking and partial credit
- [x] Result breakdown, explanations, misconception feedback, citations and retake
- [x] Mistake notes, mistake → flashcards, weak-topic map and study calendar
- [x] Offline sample and local-first storage/privacy

## If you need a shorter cut

Keep **0:00–1:00, 1:15–2:00, 3:12–4:27, 4:27–4:50**. Remove the Bayes-lab, flashcards and past-paper detail beats if the video must be under three minutes. The still image can stay the full duration of the first voiceover.
