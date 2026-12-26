import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildResponsesUrl,
  externalReferenceMatch,
  fallbackVisualSpec,
  generateBrief,
  generateBriefVisual,
  getAiConfig,
  hasPlotableNumericData,
  makeSourceDigest,
  parseJsonOutput,
  questionQuotas,
  runGuidedBrief,
  runVisualRouter,
  stripSourceMarkersDeep,
  validateBrief,
  validateBriefPlan,
  validateDiagram,
  validateExamQuestions
} from "../lib/ai.mjs";

const sources = [
  { id: "s1", locator: "p. 1", fileName: "notes.pdf", text: "A prior is a probability before evidence." },
  { id: "s2", locator: "p. 2", fileName: "notes.pdf", text: "A likelihood is the probability of evidence if a hypothesis is true." },
  { id: "s3", locator: "p. 3", fileName: "notes.pdf", text: "The posterior updates the prior after evidence." }
];

function goodQuestion(type, topic, answerIndex = 0) {
  const base = {
    type,
    topic,
    prompt: `A clear and specific ${type} question about ${topic} with enough detail to answer?`,
    explanation: "The supplied source gives the idea directly and explains why this answer follows.",
    sourceIds: ["s1"]
  };
  if (type === "mcq") {
    return {
      ...base,
      options: ["Correct option", "Plausible but wrong", "Also wrong", "Wrong again"],
      answerIndex,
      optionNotes: [
        "This is correct because it matches the stated source relationship.",
        "This sounds plausible but reverses the conditional direction.",
        "This confuses the evidence with the hypothesis.",
        "This confuses a marginal probability with a conditional one."
      ]
    };
  }
  if (type === "numeric") {
    return {
      ...base,
      answer: 0.25,
      tolerance: 0.01,
      unit: "",
      misconception: "A tempting mistake is to use the healthy group as the numerator instead of the positive-test group."
    };
  }
  return { ...base, modelAnswer: "A concise full-credit model answer.", rubric: ["Names the key idea", "Explains the link"] };
}

test("Azure config and Responses URL accept common endpoint shapes", () => {
  const config = getAiConfig({
    AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com/openai/v1",
    AZURE_OPENAI_API_KEY: "not-a-real-key",
    AZURE_OPENAI_DEPLOYMENT: "gpt-5.4-mini"
  });
  assert.equal(config.enabled, true);
  assert.equal(config.model, "gpt-5.4-mini");
  assert.equal(buildResponsesUrl(config.endpoint), "https://example.openai.azure.com/openai/v1/responses");
  assert.equal(
    buildResponsesUrl("https://example.openai.azure.com/"),
    "https://example.openai.azure.com/openai/v1/responses"
  );
  assert.equal(getAiConfig({}).enabled, false);
});

test("source digest keeps ids and reports truncation", () => {
  const small = makeSourceDigest(sources, 5000);
  assert.equal(small.truncated, false);
  assert.deepEqual(small.includedIds, ["s1", "s2", "s3"]);
  assert.match(small.text, /\[s1\]/);
  const large = makeSourceDigest(
    sources.map((source) => ({ ...source, text: "word ".repeat(2000) })),
    1800
  );
  assert.equal(large.truncated, true);
  assert.ok(large.includedIds.length >= 1);
});

test("JSON parsing recovers raw LaTeX escapes from model output", () => {
  const raw = '{"formula":"P = \\frac{a}{b} + \\log(x) + \\sigma^2"}';
  const parsed = parseJsonOutput(raw);
  assert.equal(parsed.formula, "P = \\frac{a}{b} + \\log(x) + \\sigma^2");
});

test("a valid study brief passes and the seed brief is valid", async () => {
  const seed = JSON.parse(
    await readFile(new URL("../seed/demo-notebook.json", import.meta.url), "utf8")
  );
  const checked = validateBrief(seed.brief, seed.sources);
  assert.equal(checked.sections.length, 3);
  assert.equal(checked.sections[0].heading, "The update rule");
  assert.equal(checked.keyTerms.length, 6);
  assert.equal(checked.diagram.type, "flow");
  assert.equal(checked.diagram.steps.length, 4);

  const brief = validateBrief(
    {
      overview: "This is a short but complete overview of the source material for revision.",
      sections: [
        {
          heading: "One",
          summary: "A paragraph that clearly summarises the important source idea in enough detail.",
          bullets: ["A useful bullet from the source"],
          formula: null,
          sourceIds: ["s1"]
        },
        {
          heading: "Two",
          summary: "Another paragraph that explains a different idea from the supplied source extracts.",
          bullets: ["A second useful bullet", "Another useful idea"],
          formula: "P(H \\mid E)",
          sourceIds: ["s2", "s3"]
        }
      ],
      keyTerms: [{ term: "Prior", definition: "A probability before evidence arrives.", sourceIds: ["s1"] }]
    },
    sources
  );
  assert.equal(brief.sections.length, 2);
});

test("study brief diagrams are validated, optional for old briefs, and support compare", async () => {
  const seed = JSON.parse(
    await readFile(new URL("../seed/demo-notebook.json", import.meta.url), "utf8")
  );
  const compare = structuredClone(seed.brief);
  compare.diagram = {
    type: "compare",
    title: "Sensitivity versus positive predictive value",
    caption: "Both look like probabilities about a test, but they condition on different things.",
    columns: [
      { heading: "Sensitivity", items: ["Conditions on having the disease.", "Measures P(test positive | disease)."], sourceIds: ["s2"] },
      { heading: "Positive predictive value", items: ["Conditions on testing positive.", "Depends on prevalence as well as the test."], sourceIds: ["s3"] }
    ]
  };
  const checked = validateBrief(compare, seed.sources, { requireDiagram: true });
  assert.equal(checked.diagram.type, "compare");
  assert.equal(checked.diagram.columns.length, 2);

  const missing = structuredClone(seed.brief);
  delete missing.diagram;
  assert.throws(
    () => validateBrief(missing, seed.sources, { requireDiagram: true }),
    /visual diagram/
  );

  const inventedCitation = structuredClone(seed.brief);
  inventedCitation.diagram.steps[0].sourceIds = ["s99"];
  assert.throws(
    () => validateBrief(inventedCitation, seed.sources, { requireDiagram: true }),
    /invalid source id/
  );
});

test("study brief with an invented source id is rejected", () => {
  assert.throws(
    () =>
      validateBrief(
        {
          overview: "This is a short but complete overview of the source material for revision.",
          sections: [
            {
              heading: "One",
              summary: "A paragraph that summarises an important idea from the supplied source.",
              bullets: ["A useful bullet"],
              formula: null,
              sourceIds: ["s99"]
            },
            {
              heading: "Two",
              summary: "Another paragraph that summarises a different idea from the source extracts.",
              bullets: ["Another bullet"],
              formula: null,
              sourceIds: ["s2"]
            }
          ]
        },
        sources
      ),
    /invalid source id/
  );
});

test("exam validation enforces exact type quotas, marks and citations", () => {
  assert.deepEqual(questionQuotas(5), { mcq: 2, numeric: 1, short: 2 });
  assert.deepEqual(questionQuotas(10), { mcq: 4, numeric: 3, short: 3 });
  const raw = {
    questions: [
      goodQuestion("mcq", "Prior", 0),
      goodQuestion("mcq", "Likelihood", 1),
      goodQuestion("numeric", "Posterior", 0),
      goodQuestion("short", "Prior", 0),
      goodQuestion("short", "Likelihood", 0)
    ]
  };
  const checked = validateExamQuestions(raw, sources, { count: 5 });
  assert.equal(checked.length, 5);
  assert.deepEqual(checked.map((question) => question.marks), [1, 1, 2, 3, 3]);
  assert.deepEqual(checked.map((question) => question.id), ["q1", "q2", "q3", "q4", "q5"]);

  const badCitation = structuredClone(raw);
  badCitation.questions[0].sourceIds = ["s7"];
  assert.throws(
    () => validateExamQuestions(badCitation, sources, { count: 5 }),
    /invalid source id/
  );

  const badQuota = structuredClone(raw);
  badQuota.questions[4].type = "mcq";
  assert.throws(
    () => validateExamQuestions(badQuota, sources, { count: 5 }),
    /MCQ|mcq|quota|Expected/
  );

  const repeated = structuredClone(raw);
  repeated.questions[0].prompt = repeated.questions[1].prompt;
  assert.throws(
    () => validateExamQuestions(repeated, sources, { count: 5 }),
    /repeats a previous prompt/
  );

  const previous = structuredClone(raw);
  assert.throws(
    () => validateExamQuestions(previous, sources, { count: 5, avoidPrompts: [raw.questions[0].prompt] }),
    /repeats a previous prompt/
  );
});

test("exam prompts must be self-contained and not point back to notes or examples", () => {
  const makeExam = () => ({
    questions: [
      goodQuestion("mcq", "Prior", 0),
      goodQuestion("mcq", "Likelihood", 1),
      goodQuestion("numeric", "Posterior", 0),
      goodQuestion("short", "Prior", 0),
      goodQuestion("short", "Likelihood", 0)
    ]
  });

  const reportExample = makeExam();
  reportExample.questions[2].prompt =
    "In Example 2, how many points are in the new Cluster 1 after the reassignment shown? Give your answer as an integer.";
  assert.throws(
    () => validateExamQuestions(reportExample, sources, { count: 5 }),
    /not self-contained/
  );

  const slideReference = makeExam();
  slideReference.questions[0].prompt =
    "According to the slide, which of the following choices best describes the prior probability?";
  assert.throws(
    () => validateExamQuestions(slideReference, sources, { count: 5 }),
    /not self-contained/
  );

  const standalone = makeExam();
  standalone.questions[2].prompt =
    "A group of 1,000 people has 10 with a disease; 9 of those 10 test positive. How many true positives are there? Give your answer as an integer.";
  const checked = validateExamQuestions(standalone, sources, { count: 5 });
  assert.match(checked[2].prompt, /1,000 people/);

  assert.equal(externalReferenceMatch("How does a node split in a decision tree?"), null);
  assert.match(
    externalReferenceMatch("What happens to the value shown in the diagram?"),
    /shown|diagram/i
  );
  assert.match(
    externalReferenceMatch("What is the objective of K-means described in these notes?"),
    /notes/i
  );
  assert.match(
    externalReferenceMatch("What should happen next according to the notes?"),
    /notes/i
  );
  assert.match(
    externalReferenceMatch("What do the notes imply about the next centroid update?"),
    /notes/i
  );
  assert.deepEqual(
    stripSourceMarkersDeep({
      prompt: "What is the updated centroid [s1] of these points? [s2, s3]",
      sourceIds: ["s1"]
    }),
    { prompt: "What is the updated centroid of these points?", sourceIds: ["s1"] }
  );
});

test("plot visual specs validate numbers, chart shape and citations", () => {
  const valid = {
    type: "plot",
    chart: "scatter",
    title: "Sepal length against petal length",
    caption: "The two labelled species occupy different regions of the measured plane.",
    xLabel: "Petal length (cm)",
    yLabel: "Sepal length (cm)",
    series: [
      { label: "Setosa", points: [{ x: 1.4, y: 5.1 }, { x: 1.5, y: 4.9 }, { x: 1.6, y: 5.2 }] },
      { label: "Versicolor", points: [{ x: 4.2, y: 5.9 }, { x: 4.5, y: 6.1 }] }
    ],
    guides: [{ label: "Boundary", from: [1.8, 5], to: [4, 6.4] }],
    sourceIds: ["s1"]
  };
  const checked = validateDiagram(valid, new Set(["s1", "s2"]));
  assert.equal(checked.type, "plot");
  assert.equal(checked.chart, "scatter");
  assert.equal(checked.series.length, 2);
  assert.deepEqual(checked.guides[0].from, [1.8, 5]);

  // Small tables can contain a category with only one observed row. That point
  // is still honest scatter data; requiring a second point forced the router
  // to discard an otherwise valid Iris plot and fall back to a flow diagram.
  const singletonSeries = structuredClone(valid);
  singletonSeries.series.push({ label: "Virginica", points: [{ x: 4.9, y: 6.5 }] });
  assert.equal(validateDiagram(singletonSeries, new Set(["s1"])).series.length, 3);

  const onePointLine = structuredClone(valid);
  onePointLine.chart = "line";
  onePointLine.series = [{ label: "Only one", points: [{ x: 1, y: 2 }] }];
  assert.throws(() => validateDiagram(onePointLine, new Set(["s1"])), /needs 2–24 points/);

  const bar = validateDiagram(
    {
      type: "plot",
      chart: "bar",
      title: "Diagnoses by test result",
      caption: "A bar chart of the four counts reported in the excerpt.",
      xLabel: "Test group",
      yLabel: "People",
      bars: [
        { label: "True positive", value: 9 },
        { label: "False negative", value: 1 },
        { label: "False positive", value: 99 },
        { label: "True negative", value: 891 }
      ],
      sourceIds: ["s1"]
    },
    new Set(["s1"])
  );
  assert.equal(bar.bars.length, 4);

  const badCitation = structuredClone(valid);
  badCitation.sourceIds = ["s9"];
  assert.throws(() => validateDiagram(badCitation, new Set(["s1"])), /invalid source id/);

  const badPoint = structuredClone(valid);
  badPoint.series[0].points[0].x = Number.NaN;
  assert.throws(() => validateDiagram(badPoint, new Set(["s1"])), /finite x and y/);

  const tooFewBars = structuredClone(bar);
  tooFewBars.bars = [{ label: "Only one", value: 1 }];
  assert.throws(() => validateDiagram(tooFewBars, new Set(["s1"])), /2–8 bars/);
});

test("3D visual specs validate presets, slots, parameters and citations", () => {
  const valid = {
    type: "scene3d",
    preset: "solar-system",
    title: "Planets around the Sun",
    caption: "A schematic orbit view with three labelled planets and the central star.",
    params: { planetCount: 3 },
    labels: [
      { slot: "star", label: "Sun", detail: "The central star.", sourceIds: ["s1"] },
      { slot: "planet_3", label: "Outer planet", sourceIds: ["s2"] },
      { slot: "orbit_2", label: "Orbit", detail: "A repeating path around the star.", sourceIds: ["s2"] }
    ]
  };
  const checked = validateDiagram(valid, new Set(["s1", "s2"]));
  assert.equal(checked.type, "scene3d");
  assert.equal(checked.preset, "solar_system");
  assert.equal(checked.params.planetCount, 3);
  assert.equal(checked.labels.length, 3);

  const atom = validateDiagram(
    {
      type: "scene3d",
      preset: "atom",
      title: "A lithium atom",
      caption: "A schematic view of the nucleus, two electron shells and their electrons.",
      params: { electronCount: 3 },
      labels: [
        { slot: "nucleus", label: "Nucleus", detail: "The dense centre.", sourceIds: ["s1"] },
        { slot: "electron", label: "Electron", detail: "Occupies a shell.", sourceIds: ["s1"] },
        { slot: "shell", label: "Electron shell", detail: "A region around the nucleus.", sourceIds: ["s1"] }
      ]
    },
    new Set(["s1"])
  );
  assert.equal(atom.params.electronCount, 3);

  const badSlot = structuredClone(valid);
  badSlot.labels[1].slot = "black_hole";
  assert.throws(() => validateDiagram(badSlot, new Set(["s1", "s2"])), /unique solar_system slot/);

  const badPlanet = structuredClone(valid);
  badPlanet.params.planetCount = 2;
  assert.throws(() => validateDiagram(badPlanet, new Set(["s1", "s2"])), /exceeds planetCount/);

  const badCitation = structuredClone(valid);
  badCitation.labels[0].sourceIds = ["s99"];
  assert.throws(() => validateDiagram(badCitation, new Set(["s1", "s2"])), /invalid source id/);

  const badParam = structuredClone(atom);
  badParam.params.electrons = 3;
  assert.throws(() => validateDiagram(badParam, new Set(["s1"])), /does not support param/);
});

test("fallback visual uses only cited brief sections", () => {
  const brief = {
    sections: [
      { heading: "Prior", summary: "A prior is the probability before evidence arrives.", bullets: ["First point."], sourceIds: ["s1"] },
      { heading: "Likelihood", summary: "A likelihood is the evidence probability if the hypothesis is true.", bullets: ["Second point."], sourceIds: ["s2"] },
      { heading: "Posterior", summary: "The posterior is the updated probability after evidence.", bullets: ["Third point."], sourceIds: ["s1"] }
    ]
  };
  const fallback = fallbackVisualSpec({ brief, validIds: new Set(["s1", "s2"]) });
  assert.equal(fallback.type, "flow");
  assert.equal(fallback.steps.length, 3);
  assert.match(fallback.steps[0].detail, /probability before evidence/);

  const two = fallbackVisualSpec({ brief: { sections: brief.sections.slice(0, 2) }, validIds: new Set(["s1", "s2"]) });
  assert.equal(two.type, "compare");
  assert.equal(two.columns.length, 2);
  assert.ok(two.columns.every((column) => column.items.length >= 2));
});

test("LangGraph visual router repairs an invalid plot and falls back when 3D keeps failing", async () => {
  const brief = {
    overview: "A summary of three connected ideas from the notes.",
    sections: [
      { heading: "Prior", summary: "A prior is the probability before evidence arrives.", bullets: ["A prior comes first."], sourceIds: ["s1"] },
      { heading: "Likelihood", summary: "A likelihood is the evidence probability if the hypothesis is true.", bullets: ["A likelihood weighs the evidence."], sourceIds: ["s2"] },
      { heading: "Posterior", summary: "The posterior is the updated probability after evidence.", bullets: ["The posterior comes last."], sourceIds: ["s1"] }
    ]
  };
  const validPlot = {
    type: "plot",
    chart: "bar",
    title: "Evidence counts",
    caption: "The counts reported in the source material.",
    xLabel: "Group",
    yLabel: "Count",
    bars: [{ label: "First", value: 3 }, { label: "Second", value: 5 }],
    sourceIds: ["s1"]
  };
  let plotCalls = 0;
  const repaired = await runVisualRouter({
    title: "Test notebook",
    subject: "Testing",
    brief,
    sources,
    callModel: async ({ instructions }) => {
      if (instructions.includes("visual-format router")) {
        return { text: '{"kind":"plot","reason":"The brief contains counts."}' };
      }
      if (instructions.includes("Create a PLOT:")) {
        plotCalls += 1;
        return { text: plotCalls === 1 ? '{"type":"plot","title":"Bad"}' : JSON.stringify(validPlot) };
      }
      throw new Error("Unexpected model request in plot router test.");
    }
  });
  assert.equal(repaired.visual.type, "plot");
  assert.equal(plotCalls, 2);
  assert.equal(repaired.visualMeta.fallbackUsed, false);
  assert.equal(repaired.visualMeta.attempts, 2);
  assert.equal(repaired.visualMeta.primaryKind, "plot");

  let failedCalls = 0;
  const failed = await runVisualRouter({
    title: "Test notebook",
    subject: "Testing",
    brief,
    sources,
    callModel: async ({ instructions }) => {
      if (instructions.includes("visual-format router")) {
        return { text: '{"kind":"scene3d","reason":"A structure seems useful."}' };
      }
      failedCalls += 1;
      return { text: '{"type":"plot","title":"Wrong kind"}' };
    }
  });
  assert.equal(failed.visual.type, "flow");
  assert.equal(failed.visualMeta.fallbackUsed, true);
  assert.equal(failed.visualMeta.attempts, 4);
  assert.equal(failedCalls, 4);
  assert.equal(failed.visual.steps.length, 3);
  assert.ok(failed.visual.steps.every((step) => step.sourceIds.length >= 1));
});

test("exam generation can require misconception notes for MCQ and numeric questions", async () => {
  const raw = {
    questions: [
      goodQuestion("mcq", "Prior", 0),
      goodQuestion("mcq", "Likelihood", 1),
      goodQuestion("numeric", "Posterior"),
      goodQuestion("short", "Prior"),
      goodQuestion("short", "Likelihood")
    ]
  };
  const checked = validateExamQuestions(raw, sources, { count: 5, requireMisconceptions: true });
  assert.equal(checked[0].optionNotes.length, 4);
  assert.match(checked[0].optionNotes[1], /conditional/);
  assert.match(checked[2].misconception, /tempting mistake/);

  const missingOptionNotes = structuredClone(raw);
  delete missingOptionNotes.questions[0].optionNotes;
  assert.throws(
    () => validateExamQuestions(missingOptionNotes, sources, { count: 5, requireMisconceptions: true }),
    /optionNotes/
  );

  const missingNumericTrap = structuredClone(raw);
  delete missingNumericTrap.questions[2].misconception;
  assert.throws(
    () => validateExamQuestions(missingNumericTrap, sources, { count: 5, requireMisconceptions: true }),
    /misconception/
  );

  const shortOptionNotes = structuredClone(raw);
  shortOptionNotes.questions[0].optionNotes = ["only one note"];
  assert.throws(
    () => validateExamQuestions(shortOptionNotes, sources, { count: 5, requireMisconceptions: true }),
    /exactly four strings/
  );

  const seed = JSON.parse(
    await readFile(new URL("../seed/demo-notebook.json", import.meta.url), "utf8")
  );
  assert.ok(seed.exams[0].questions.filter((question) => question.type === "mcq").every((question) => question.optionNotes?.length === 4));
  assert.ok(seed.exams[0].questions.filter((question) => question.type === "numeric").every((question) => question.misconception));
});

test("guided brief preserves worked examples and repairs a gap found by its coverage audit", async () => {
  const plan = {
    overview: "These notes explain how a prior becomes a posterior and why a test result also depends on the base rate.",
    sections: [
      {
        heading: "The update rule",
        focus: "Explain how evidence changes a prior probability and apply the rule to a positive test.",
        mustInclude: ["Worked update after a positive test"],
        sourceIds: ["s1", "s2"]
      },
      {
        heading: "Reading predictive value",
        focus: "Explain why the same test can imply different positive predictive values in different groups.",
        mustInclude: ["Base-rate effect on positive predictive value"],
        sourceIds: ["s3"]
      }
    ],
    keyTerms: [{ term: "Prior", definition: "A probability held before the evidence arrives.", sourceIds: ["s1"] }]
  };
  const baseSection = {
    heading: "The update rule",
    summary: "A prior is updated after evidence arrives. The posterior combines the prior with the likelihood of the observed evidence.",
    bullets: ["The prior comes before the evidence.", "The posterior is the revised probability."],
    formula: "P(H \\mid E)",
    workedExamples: [],
    sourceIds: ["s1", "s2"]
  };
  let sectionCalls = 0;
  let auditCalls = 0;
  const seen = [];
  const result = await runGuidedBrief({
    config: { model: "fake-model" },
    title: "Guided test",
    subject: "Testing",
    sources,
    callModel: async ({ instructions }) => {
      if (instructions.includes("BRIEF PLANNER")) {
        seen.push("plan");
        return { text: JSON.stringify(plan), usage: { total_tokens: 100 } };
      }
      if (instructions.includes("SECTION WRITER")) {
        seen.push(instructions.includes("COVERAGE REPAIR") ? "repair" : "write");
        if (instructions.includes("TARGET SECTION 1 OF 2")) {
          sectionCalls += 1;
          if (sectionCalls === 1) return { text: '{"heading":"Broken"}' };
          if (instructions.includes("COVERAGE REPAIR")) {
            return {
              text: JSON.stringify({
                ...baseSection,
                workedExamples: [
                  {
                    title: "Positive test update",
                    question: "What is the updated probability after a positive test?",
                    steps: ["Start from the prior.", "Weight it by the likelihood of a positive test."],
                    answer: "The posterior is the normalised weighted probability.",
                    sourceIds: ["s2"]
                  }
                ]
              }),
              usage: { total_tokens: 200 }
            };
          }
          return { text: JSON.stringify(baseSection), usage: { total_tokens: 180 } };
        }
        return {
          text: JSON.stringify({
            heading: "Reading predictive value",
            summary: "A positive predictive value asks how likely the condition is among people who tested positive. That depends on how common the condition was before testing.",
            bullets: ["A positive result has a different meaning when the base rate changes."],
            formula: null,
            sourceIds: ["s3"]
          }),
          usage: { total_tokens: 160 }
        };
      }
      if (instructions.includes("BRIEF COVERAGE REVIEWER")) {
        auditCalls += 1;
        seen.push("audit-" + auditCalls);
        return {
          text: JSON.stringify(
            auditCalls === 1
              ? {
                  verdict: "needs_revision",
                  summary: "A worked update from the notes is missing.",
                  missingSections: [{ index: 1, issue: "The worked positive-test update is omitted.", add: "Integrate the original worked calculation with its steps and answer." }]
                }
              : { verdict: "complete", summary: "The worked example and all main ideas are present.", missingSections: [] }
          ),
          usage: { total_tokens: 90 }
        };
      }
      throw new Error("Unexpected request: " + instructions.slice(0, 80));
    }
  });
  assert.deepEqual(seen, ["plan", "write", "write", "write", "audit-1", "repair", "audit-2"]);
  assert.equal(result.pipeline, "guided-sections-v1");
  assert.equal(result.brief.sections.length, 2);
  assert.equal(result.brief.sections[0].workedExamples.length, 1);
  assert.equal(result.brief.sections[0].workedExamples[0].steps.length, 2);
  assert.equal(result.quality.coverageReview, "complete");
  assert.equal(result.quality.reviewPasses, 2);
  assert.equal(result.quality.revisedSections.length, 1);
  assert.equal(result.usage.length, 6);
});

test("generateBrief runs the guided pipeline before the visual router", async () => {
  const flow = {
    type: "flow",
    title: "How the posterior is formed",
    caption: "A sourced reading path from the prior through the evidence to the posterior.",
    steps: [
      { label: "Prior", detail: "Begin with the probability before evidence arrives.", sourceIds: ["s1"] },
      { label: "Evidence", detail: "Use the likelihood of the evidence.", sourceIds: ["s2"] },
      { label: "Posterior", detail: "Update the prior to the probability after evidence.", sourceIds: ["s3"] }
    ]
  };
  let visualGenerations = 0;
  const generated = await generateBrief(
    { model: "fake-model", enabled: true },
    { title: "Guided test", subject: "Testing", sources },
    {
      callModel: async ({ instructions }) => {
        if (instructions.includes("BRIEF PLANNER")) {
          return {
            text: JSON.stringify({
              overview: "A short plan for prior, evidence and posterior.",
              sections: [
                { heading: "Before and after evidence", focus: "Explain prior, likelihood and posterior as a sequence.", mustInclude: ["Prior before evidence", "Posterior after evidence"], sourceIds: ["s1", "s3"] },
                { heading: "Weighing the evidence", focus: "Explain that a likelihood is the chance of evidence under a hypothesis.", mustInclude: ["Likelihood meaning"], sourceIds: ["s2"] }
              ],
              keyTerms: []
            })
          };
        }
        if (instructions.includes("SECTION WRITER")) {
          const second = instructions.includes("TARGET SECTION 2 OF 2");
          return {
            text: JSON.stringify({
              heading: second ? "Weighing the evidence" : "Before and after evidence",
              summary: second
                ? "A likelihood describes how probable the observed evidence is if a hypothesis is true. It is the ingredient that connects evidence to a hypothesis."
                : "A prior is the probability before evidence. The posterior is the updated probability after that evidence is taken into account.",
              bullets: second
                ? ["The likelihood is conditional on the hypothesis."]
                : ["The prior comes before evidence.", "The posterior follows the update."],
              formula: null,
              sourceIds: second ? ["s2"] : ["s1", "s3"]
            })
          };
        }
        if (instructions.includes("BRIEF COVERAGE REVIEWER")) {
          return { text: JSON.stringify({ verdict: "complete", summary: "The plan is covered.", missingSections: [] }) };
        }
        if (instructions.includes("visual-format router")) {
          return { text: JSON.stringify({ kind: "flow", reason: "The notes describe a sequence." }) };
        }
        if (instructions.includes("Create a FLOW for a process")) {
          visualGenerations += 1;
          return { text: JSON.stringify(flow) };
        }
        throw new Error("Unexpected request: " + instructions.slice(0, 80));
      }
    }
  );
  assert.equal(generated.pipeline, "guided-sections-v1");
  assert.equal(generated.brief.sections.length, 2);
  assert.equal(generated.brief.diagram.type, "flow");
  assert.equal(generated.visualMeta.primaryKind, "flow");
  assert.equal(visualGenerations, 1);
});

test("Try a plot is an optional hint that still requires real numeric values", async () => {
  const brief = {
    overview: "A summary of three connected ideas from the notes.",
    sections: [
      { heading: "Prior", summary: "A prior is the probability before evidence arrives.", bullets: ["A prior comes first."], sourceIds: ["s1"] },
      { heading: "Likelihood", summary: "A likelihood is the evidence probability if the hypothesis is true.", bullets: ["A likelihood weighs evidence."], sourceIds: ["s2"] },
      { heading: "Posterior", summary: "The posterior is the updated probability after evidence.", bullets: ["The posterior comes last."], sourceIds: ["s3"] }
    ],
    keyTerms: []
  };
  const bar = {
    type: "plot",
    chart: "bar",
    title: "Evidence counts",
    caption: "The counts reported in the source material.",
    xLabel: "Group",
    yLabel: "Count",
    bars: [{ label: "First", value: 3 }, { label: "Second", value: 5 }],
    sourceIds: ["s1"]
  };
  const numericSources = [{ id: "s1", locator: "p. 1", text: "The first group has 3 patients and the second group has 5 patients." }];
  assert.equal(hasPlotableNumericData(sources), false);
  assert.equal(hasPlotableNumericData(numericSources), true);
  let routeCalls = 0;
  const chosen = await generateBriefVisual(
    { model: "fake-model", enabled: true },
    { title: "Test", subject: "Testing", brief, sources: numericSources, kind: "plot" },
    {
      callModel: async ({ instructions }) => {
        if (instructions.includes("visual-format router")) routeCalls += 1;
        if (instructions.includes("Create a PLOT:")) return { text: JSON.stringify(bar) };
        throw new Error("Unexpected request");
      }
    }
  );
  assert.equal(chosen.diagram.type, "plot");
  assert.equal(chosen.visualMeta.manual, true);
  assert.equal(routeCalls, 0);

  let modelCalls = 0;
  await assert.rejects(
    () =>
      generateBriefVisual(
        { model: "fake-model", enabled: true },
        { title: "Test", subject: "Testing", brief, sources, kind: "plot" },
        { callModel: async () => { modelCalls += 1; return { text: "{}" }; } }
      ),
    /do not contain enough real numeric values/
  );
  assert.equal(modelCalls, 0);
  await assert.rejects(
    () =>
      generateBriefVisual(
        { model: "fake-model", enabled: true },
        { title: "Test", subject: "Testing", brief, sources: numericSources, kind: "plot" },
        { callModel: async () => ({ text: '{"type":"plot","title":"Not enough data"}' }) }
      ),
    /tried a plot but could not ground one/
  );
  await assert.rejects(
    () =>
      generateBriefVisual(
        { model: "fake-model", enabled: true },
        { title: "Test", subject: "Testing", brief, sources: numericSources, kind: "scene3d" },
        { callModel: async () => { modelCalls += 1; return { text: "{}" }; } }
      ),
    /Interactive 3D stays automatic/
  );
  assert.equal(modelCalls, 0);
});
