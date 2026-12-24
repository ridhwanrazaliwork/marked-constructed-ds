import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { extractFile, ExtractionError, fileKindFromName } from "../lib/extraction.mjs";

async function extractFixture(name) {
  return extractFile(await readFile(new URL(`./fixtures/${name}`, import.meta.url)), name);
}

test("Markdown notes are split into source parts with headings cleaned", async () => {
  const result = await extractFixture("circuits-notes.md");
  assert.equal(result.kind, "text");
  assert.equal(result.unit, "parts");
  assert.equal(result.blocks.length, 2);
  assert.match(result.blocks[0].text, /Ohm's law and simple circuits/);
  assert.doesNotMatch(result.blocks[0].text, /^#/);
  assert.ok(result.blocks.every((block) => block.locator.startsWith("part ")));
});

test("PDF extraction keeps page locators and readable content", async () => {
  const result = await extractFixture("rock-cycle.pdf");
  assert.equal(result.kind, "pdf");
  assert.equal(result.pageCount, 1);
  assert.equal(result.blocks[0].locator, "p. 1");
  assert.match(result.blocks[0].text, /Igneous rocks form when molten material cools/);
});

test("PowerPoint extraction keeps slide locators", async () => {
  const result = await extractFixture("rock-cycle.pptx");
  assert.equal(result.kind, "pptx");
  assert.equal(result.pageCount, 4);
  assert.equal(result.blocks.length, 4);
  assert.equal(result.blocks[0].locator, "slide 1");
  assert.match(result.blocks[1].text, /Weathering breaks existing rock/);
});

test("PowerPoint extraction does not mistake other DrawingML tags for text runs", async () => {
  const zip = new JSZip();
  zip.file(
    "ppt/slides/slide1.xml",
    [
      '<p:sld xmlns:p="p" xmlns:a="a" xmlns:a14="a14"><p:cSld><p:spTree>',
      '<p:pic><p:spPr><a:xfrm/><a:extLst><a:ext uri="{AF507438-7753-43E0-B8FC-AC1667EBCBE1}"><a14:hiddenEffects xmlns:a14="a14"><a:effectLst><a:outerShdw><a:schemeClr val="bg2"/></a:outerShdw></a:effectLst></a14:hiddenEffects></a:ext></a:extLst></p:spPr></p:pic>',
      '<p:sp><p:txBody><a:p><a:r><a:t>What does K-means repeat?</a:t></a:r></a:p></p:txBody></p:sp>',
      "</p:spTree></p:cSld></p:sld>"
    ].join("")
  );
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  const result = await extractFile(buffer, "tag-prefix-regression.pptx");
  assert.equal(result.blocks.length, 1);
  assert.match(result.blocks[0].text, /What does K-means repeat\?/);
  assert.doesNotMatch(result.blocks[0].text, /<a:|<\/a:|xmlns|a14:|hiddenEffects/);
});

test("Word extraction returns usable parts", async () => {
  const result = await extractFixture("rock-cycle.docx");
  assert.equal(result.kind, "docx");
  assert.equal(result.pageCount, 1);
  assert.match(result.blocks[0].text, /The rock cycle describes how rocks change/);
});

test("unsupported and empty files fail with a visible extraction error", async () => {
  assert.throws(() => fileKindFromName("notes.pages"), (error) => {
    assert.equal(error instanceof ExtractionError, true);
    assert.equal(error.code, "UNSUPPORTED_FILE");
    return true;
  });
  await assert.rejects(
    () => extractFile(Buffer.from("   "), "empty.txt"),
    (error) => error instanceof ExtractionError && error.code === "NO_TEXT_FOUND"
  );
});

function stubOcr(text, calls) {
  return async (url, init) => {
    calls.push(JSON.parse(init.body));
    return {
      ok: true,
      async json() {
        return { output_text: text };
      }
    };
  };
}

const OCR_TEST_CONFIG = { endpoint: "https://example.test/openai/v1", apiKey: "test", model: "gpt-5.4-mini", enabled: true };

test("a scanned PDF is OCR'd page by page through the vision model", async () => {
  const calls = [];
  const buffer = await readFile(new URL("./fixtures/scanned-page.pdf", import.meta.url));
  const result = await extractFile(buffer, "scanned-paper.pdf", {
    ocr: { config: OCR_TEST_CONFIG, fetchImpl: stubOcr("# Bayes\n\nState Bayes' theorem.", calls) }
  });
  assert.equal(result.kind, "pdf");
  assert.equal(result.pageCount, 1);
  assert.equal(result.ocrPages, 1);
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].locator, "p. 1");
  assert.match(result.blocks[0].text, /State Bayes' theorem/);
  assert.equal(calls.length, 1);
  const content = calls[0].input[0].content;
  assert.equal(content[1].type, "input_image");
  assert.ok(content[1].image_url.startsWith("data:image/png;base64,"));
});

test("a scanned PDF without the AI connection explains that OCR is needed", async () => {
  const buffer = await readFile(new URL("./fixtures/scanned-page.pdf", import.meta.url));
  await assert.rejects(
    () =>
      extractFile(buffer, "scanned-paper.pdf", {
        ocr: { config: { enabled: false } }
      }),
    (error) =>
      error instanceof ExtractionError &&
      error.code === "NO_TEXT_FOUND" &&
      /scanned/.test(error.message) &&
      /OCR/.test(error.message)
  );
});

test("a text PDF never calls OCR", async () => {
  const calls = [];
  const buffer = await readFile(new URL("./fixtures/rock-cycle.pdf", import.meta.url));
  const result = await extractFile(buffer, "rock-cycle.pdf", {
    ocr: { config: OCR_TEST_CONFIG, fetchImpl: stubOcr("wrong", calls) }
  });
  assert.equal(result.ocrPages, 0);
  assert.equal(calls.length, 0);
  assert.match(result.blocks[0].text, /Igneous rocks/);
});

test("an uploaded image is OCR'd, and a fake image is rejected", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(120, 60);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 120, 60);
  const png = canvas.toBuffer("image/png");
  const calls = [];
  const result = await extractFile(png, "notes-photo.png", {
    ocr: { config: OCR_TEST_CONFIG, fetchImpl: stubOcr("Photo text about $P(A|B)$.", calls) }
  });
  assert.equal(result.kind, "image");
  assert.equal(result.unit, "images");
  assert.equal(result.blocks[0].locator, "image 1");
  assert.match(result.blocks[0].text, /Photo text/);
  assert.equal(calls[0].input[0].content[1].image_url.slice(0, 22), "data:image/png;base64,");
  await assert.rejects(
    () =>
      extractFile(Buffer.from("not really a png at all"), "fake.png", {
        ocr: { config: OCR_TEST_CONFIG, fetchImpl: stubOcr("x", []) }
      }),
    (error) => error instanceof ExtractionError && error.code === "IMAGE_READ_FAILED"
  );
});
