import { createHash } from "node:crypto";
import { PDFParse } from "pdf-parse";
import { getAiConfig, callAzureResponses, AiProviderError } from "./ai.mjs";

export const OCR_DEFAULT_MAX_PAGES = 30;
export const OCR_TARGET_WIDTH = 1100;

const OCR_INSTRUCTIONS = [
  "You transcribe document images (scanned exam papers, slides, or photos of notes) into clean Markdown.",
  "Transcribe EVERY word and number you can read, in reading order. Do not summarise, answer or explain.",
  "Keep headings as Markdown headings, lists as lists, and tables as Markdown tables.",
  "Write mathematical notation as LaTeX inside $...$ (inline) or $$...$$ (display).",
  "If part of the image is unreadable, write [unreadable] at that point rather than guessing.",
  "If the image contains no readable text, reply with the single word: EMPTY.",
  "Return only the transcription."
].join(" ");

const IMAGE_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

export function imageMimeFromName(filename) {
  const match = /(\.[a-z0-9]+)$/i.exec(String(filename || ""));
  return match ? IMAGE_MIME[match[1].toLowerCase()] || null : null;
}

export function ocrAvailable(env = process.env) {
  return getAiConfig(env).enabled;
}

export function ocrMaxPages(env = process.env) {
  const value = Number.parseInt(env.MARKED_OCR_MAX_PAGES || "", 10);
  return Number.isFinite(value) && value > 0 ? value : OCR_DEFAULT_MAX_PAGES;
}

/* In-memory image cache so repeating the same page does not re-bill the model. */
const ocrCache = new Map();
const OCR_CACHE_LIMIT = 200;

function cacheGet(key) {
  if (!ocrCache.has(key)) return null;
  const value = ocrCache.get(key);
  ocrCache.delete(key);
  ocrCache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  ocrCache.set(key, value);
  if (ocrCache.size > OCR_CACHE_LIMIT) {
    ocrCache.delete(ocrCache.keys().next().value);
  }
}

export async function ocrImageBuffer(buffer, { mime = "image/png", config, fetchImpl } = {}) {
  const cfg = config || getAiConfig(process.env);
  const key = createHash("sha256").update(buffer).digest("hex");
  const cached = cacheGet(key);
  if (cached !== null) return cached;
  const imageUrl = `data:${mime};base64,${buffer.toString("base64")}`;
  const result = await callAzureResponses(
    cfg,
    {
      instructions: OCR_INSTRUCTIONS,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: "Transcribe this image now." },
            { type: "input_image", image_url: imageUrl }
          ]
        }
      ],
      maxOutputTokens: 4000,
      timeoutMs: 120000
    },
    fetchImpl ? { fetchImpl } : undefined
  );
  let text = String(result.text || "").trim();
  if (/^EMPTY\.?$/i.test(text)) text = "";
  cacheSet(key, text);
  return text;
}

export async function ocrPdfPages(buffer, pageNumbers, { config, fetchImpl, maxPages } = {}) {
  const cfg = config || getAiConfig(process.env);
  if (!cfg.enabled) {
    throw new AiProviderError(
      "OCR needs the Azure AI connection. Add Azure settings in .env and restart the server.",
      503
    );
  }
  const limit = maxPages || OCR_DEFAULT_MAX_PAGES;
  const pages = pageNumbers.slice(0, limit);
  const skipped = Math.max(0, pageNumbers.length - pages.length);
  const results = new Map();
  const parser = new PDFParse({ data: buffer });
  try {
    for (const pageNumber of pages) {
      let page;
      try {
        const shot = await parser.getScreenshot({
          desiredWidth: OCR_TARGET_WIDTH,
          partial: [pageNumber],
          imageBuffer: true
        });
        page = shot.pages.find((item) => item.pageNumber === pageNumber) || shot.pages[0];
      } catch {
        continue;
      }
      if (!page?.data?.length) continue;
      const png = Buffer.from(page.data);
      const text = await ocrImageBuffer(png, { mime: "image/png", config: cfg, fetchImpl });
      results.set(pageNumber, text);
    }
  } finally {
    try {
      await parser.destroy();
    } catch {
      /* ignoring cleanup failures */
    }
  }
  return { pages: results, skipped };
}
