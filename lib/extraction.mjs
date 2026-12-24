import path from "node:path";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import JSZip from "jszip";
import { getAiConfig } from "./ai.mjs";
import { imageMimeFromName, ocrImageBuffer, ocrPdfPages, ocrMaxPages } from "./ocr.mjs";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const ACCEPTED_EXTENSIONS = [
  ".pdf",
  ".pptx",
  ".docx",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".txt",
  ".md",
  ".markdown"
];
const MIN_PAGE_TEXT_CHARS = 40;

export class ExtractionError extends Error {
  constructor(message, code = "EXTRACTION_FAILED", status = 400) {
    super(message);
    this.name = "ExtractionError";
    this.code = code;
    this.status = status;
  }
}

export function fileKindFromName(filename) {
  const extension = path.extname(String(filename || "")).toLowerCase();
  if (extension === ".pdf") return "pdf";
  if (extension === ".pptx") return "pptx";
  if (extension === ".docx") return "docx";
  if (imageMimeFromName(filename)) return "image";
  if ([".txt", ".md", ".markdown"].includes(extension)) return "text";
  throw new ExtractionError(
    `Unsupported file type "${extension || "unknown"}". Use PDF, PPTX, DOCX, PNG/JPG/WEBP, TXT or Markdown.`,
    "UNSUPPORTED_FILE"
  );
}

export function cleanExtractedText(value) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .replaceAll("\u0000", "")
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replaceAll("\u00a0", " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeEntities(value) {
  return String(value)
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(Number.parseInt(hex, 16));
      } catch {
        return " ";
      }
    })
    .replace(/&#(\d+);/g, (_, decimal) => {
      try {
        return String.fromCodePoint(Number.parseInt(decimal, 10));
      } catch {
        return " ";
      }
    });
}

function ocrConfig(options) {
  return options?.ocr?.config || getAiConfig(process.env);
}

function ocrHintUnavailable() {
  return "OCR needs the AI connection. Add Azure settings in .env and restart the server.";
}

async function readPdfPages(buffer) {
  let parser;
  try {
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    return {
      pageCount: result.total,
      pages: result.pages.map((page) => ({
        num: page.num,
        text: cleanExtractedText(page.text)
      }))
    };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError(
      "Could not read this PDF. It may be corrupted or password-protected.",
      "PDF_READ_FAILED"
    );
  } finally {
    if (parser) {
      try {
        await parser.destroy();
      } catch {
        /* ignoring cleanup failures */
      }
    }
  }
}

async function extractPdf(buffer, options = {}) {
  const { pageCount, pages } = await readPdfPages(buffer);
  const textPages = pages.filter((page) => page.text.length >= MIN_PAGE_TEXT_CHARS);
  const looksScanned = pageCount > 0 && textPages.length < Math.ceil(pageCount * 0.5);

  if (!looksScanned) {
    const blocks = pages
      .filter((page) => page.text.length >= 8)
      .map((page) => ({ locator: `p. ${page.num}`, text: page.text }));
    if (!blocks.length) {
      throw new ExtractionError(
        "This PDF has no readable text.",
        "NO_TEXT_FOUND"
      );
    }
    return { kind: "pdf", pageCount, blocks, unit: "pages", ocrPages: 0 };
  }

  // Mostly-scanned PDF: render the pages that lack a text layer and OCR them
  // with the vision model. Capped so one upload cannot run forever.
  const config = ocrConfig(options);
  const missing = pages
    .filter((page) => page.text.length < MIN_PAGE_TEXT_CHARS)
    .map((page) => page.num);
  if (!missing.length) {
    throw new ExtractionError("This PDF has no readable text.", "NO_TEXT_FOUND");
  }
  if (!config?.enabled) {
    throw new ExtractionError(
      `This PDF looks scanned — it has no selectable text. ${ocrHintUnavailable()}`,
      "NO_TEXT_FOUND"
    );
  }
  let ocrResult;
  try {
    ocrResult = await ocrPdfPages(buffer, missing, {
      config,
      fetchImpl: options?.ocr?.fetchImpl,
      maxPages: options?.ocr?.maxPages || ocrMaxPages(process.env)
    });
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError(
      `OCR failed: ${error?.message || "the AI service could not read this PDF."}`,
      "OCR_FAILED",
      502
    );
  }
  const textByPage = new Map(pages.map((page) => [page.num, page.text]));
  for (const [num, text] of ocrResult.pages) {
    if (text) textByPage.set(num, cleanExtractedText(text));
  }
  const blocks = [...textByPage.entries()]
    .filter(([, text]) => text.length >= 8)
    .sort((a, b) => a[0] - b[0])
    .map(([num, text]) => ({ locator: `p. ${num}`, text }));
  if (!blocks.length) {
    throw new ExtractionError(
      "OCR found no readable text in this PDF.",
      "NO_TEXT_FOUND"
    );
  }
  return { kind: "pdf", pageCount, blocks, unit: "pages", ocrPages: ocrResult.pages.size };
}

function looksLikeImage(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mime === "image/png") {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mime === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === "image/webp") {
    return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return false;
}

async function extractImage(buffer, filename, options = {}) {
  const mime = imageMimeFromName(filename);
  if (!looksLikeImage(buffer, mime)) {
    throw new ExtractionError(
      `"${filename}" does not look like a valid ${mime === "image/jpeg" ? "JPEG" : "image"} file.`,
      "IMAGE_READ_FAILED"
    );
  }
  const config = ocrConfig(options);
  if (!config?.enabled) {
    throw new ExtractionError(
      `Photos and image files are read with OCR. ${ocrHintUnavailable()}`,
      "NO_TEXT_FOUND"
    );
  }
  let text;
  try {
    text = cleanExtractedText(
      await ocrImageBuffer(buffer, {
        mime,
        config,
        fetchImpl: options?.ocr?.fetchImpl
      })
    );
  } catch (error) {
    throw new ExtractionError(
      `OCR failed: ${error?.message || "the AI service could not read this image."}`,
      "OCR_FAILED",
      502
    );
  }
  if (text.length < 8) {
    throw new ExtractionError("No readable text was found in this image.", "NO_TEXT_FOUND");
  }
  return {
    kind: "image",
    pageCount: 1,
    blocks: [{ locator: "image 1", text }],
    unit: "images",
    ocrPages: 1
  };
}

async function extractPptx(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new ExtractionError("Could not open this PowerPoint file. Is it a valid .pptx?", "PPTX_READ_FAILED");
  }

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numberA = Number.parseInt(a.match(/slide(\d+)\.xml$/i)?.[1] || "0", 10);
      const numberB = Number.parseInt(b.match(/slide(\d+)\.xml$/i)?.[1] || "0", 10);
      return numberA - numberB;
    });

  if (!slideNames.length) {
    throw new ExtractionError("No slides were found in this PowerPoint file.", "PPTX_NO_SLIDES");
  }

  const blocks = [];
  for (let index = 0; index < slideNames.length; index += 1) {
    const xml = await zip.files[slideNames[index]].async("string");
    const paragraphs = xml
      .split(/<\/a:p>/i)
      .map((paragraph) => {
        // Match the text-run element `<a:t>` only. A loose `<a:t[^>]*>`
        // also matches `<a:txBody>`, `<a:tbl>`, `<a:extLst>`, etc. and
        // drags raw OOXML into the extracted source text.
        const pieces = [...paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi)].map((match) =>
          decodeEntities(match[1])
        );
        return pieces.join("").trim();
      })
      .filter((text) => text.length > 0)
      .join("\n");
    const text = cleanExtractedText(paragraphs);
    if (text.length >= 8) {
      blocks.push({ locator: `slide ${index + 1}`, text });
    }
  }

  if (!blocks.length) {
    throw new ExtractionError(
      "This presentation has no extractable text. Image-only slides cannot be read yet — export them as images or a scanned PDF.",
      "NO_TEXT_FOUND"
    );
  }
  return { kind: "pptx", pageCount: slideNames.length, blocks, unit: "slides" };
}

function splitParasIntoParts(paragraphs, targetSize = 1500) {
  const blocks = [];
  let current = "";
  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (current && next.length > targetSize) {
      blocks.push(current);
      current = paragraph;
    } else {
      current = next;
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

async function extractDocx(buffer) {
  let result;
  try {
    result = await mammoth.extractRawText({ buffer });
  } catch {
    throw new ExtractionError("Could not read this Word document. Is it a valid .docx?", "DOCX_READ_FAILED");
  }
  const paragraphs = cleanExtractedText(result.value)
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const parts = splitParasIntoParts(paragraphs);
  if (!parts.length) {
    throw new ExtractionError(
      "This document has no extractable text. Image-only files need OCR.",
      "NO_TEXT_FOUND"
    );
  }
  return {
    kind: "docx",
    pageCount: parts.length,
    blocks: parts.map((text, index) => ({ locator: `part ${index + 1}`, text: cleanExtractedText(text) })),
    unit: "parts"
  };
}

function stripMarkdownNoise(text) {
  return String(text)
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1");
}

function extractText(buffer, filename = "") {
  let value;
  try {
    value = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new ExtractionError("This text file is not valid UTF-8.", "TEXT_READ_FAILED");
  }
  const isMarkdown = /\.(md|markdown)$/i.test(filename);
  const paragraphs = cleanExtractedText(isMarkdown ? stripMarkdownNoise(value) : value)
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const parts = splitParasIntoParts(paragraphs);
  if (!parts.length) {
    throw new ExtractionError("This file is empty.", "NO_TEXT_FOUND");
  }
  return {
    kind: "text",
    pageCount: parts.length,
    blocks: parts.map((text, index) => ({ locator: `part ${index + 1}`, text })),
    unit: "parts"
  };
}

export async function extractFile(buffer, filename, options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ExtractionError("That file is empty.", "EMPTY_FILE");
  }
  if (buffer.length > MAX_FILE_BYTES) {
    throw new ExtractionError(
      `"${filename}" is larger than ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB.`,
      "FILE_TOO_LARGE",
      413
    );
  }
  const kind = fileKindFromName(filename);
  if (kind === "pdf") return extractPdf(buffer, options);
  if (kind === "pptx") return extractPptx(buffer);
  if (kind === "docx") return extractDocx(buffer);
  if (kind === "image") return extractImage(buffer, filename, options);
  return extractText(buffer, filename);
}
