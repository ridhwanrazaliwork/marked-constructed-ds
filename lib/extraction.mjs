import path from "node:path";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import JSZip from "jszip";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const ACCEPTED_EXTENSIONS = [".pdf", ".pptx", ".docx", ".txt", ".md", ".markdown"];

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
  if ([".txt", ".md", ".markdown"].includes(extension)) return "text";
  throw new ExtractionError(
    `Unsupported file type "${extension || "unknown"}". Use PDF, PPTX, DOCX, TXT or Markdown.`,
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

async function extractPdf(buffer) {
  let parser;
  try {
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    const blocks = result.pages
      .map((page) => ({
        locator: `p. ${page.num}`,
        text: cleanExtractedText(page.text)
      }))
      .filter((page) => page.text.length >= 8);
    if (!blocks.length) {
      throw new ExtractionError(
        "This PDF has no selectable text. Scanned PDFs need OCR, which is not enabled in this version.",
        "NO_TEXT_FOUND"
      );
    }
    return { kind: "pdf", pageCount: result.total, blocks, unit: "pages" };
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
      "This presentation has no extractable text. Image-only slides need OCR, which is not enabled yet.",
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

export async function extractFile(buffer, filename) {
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
  if (kind === "pdf") return extractPdf(buffer);
  if (kind === "pptx") return extractPptx(buffer);
  if (kind === "docx") return extractDocx(buffer);
  return extractText(buffer, filename);
}
