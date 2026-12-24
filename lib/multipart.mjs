import Busboy from "busboy";
import path from "node:path";

export class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

/**
 * Small multipart wrapper around busboy. It accepts files from the "files"
 * field only and enforces a per-file byte limit while streaming.
 */
export function parseMultipart(req, { maxFiles = 5, maxFileBytes = 15 * 1024 * 1024 } = {}) {
  if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("multipart/form-data")) {
    return Promise.reject(new UploadError("Send the upload as multipart/form-data."));
  }
  return new Promise((resolve, reject) => {
    let busboy;
    try {
      busboy = Busboy({
        headers: req.headers,
        limits: { files: maxFiles, fileSize: maxFileBytes, fields: 20, parts: 30, fieldSize: 4096 }
      });
    } catch (error) {
      reject(new UploadError("The upload form could not be read."));
      return;
    }

    const fields = {};
    const files = [];
    let aborted = false;

    busboy.on("field", (name, value) => {
      if (typeof name === "string" && !Object.hasOwn(fields, name)) fields[name] = value;
    });

    busboy.on("file", (name, stream, info) => {
      if (name !== "files") {
        stream.resume();
        return;
      }
      const chunks = [];
      let truncated = false;
      stream.on("limit", () => {
        truncated = true;
      });
      stream.on("data", (chunk) => {
        if (!truncated) chunks.push(chunk);
      });
      stream.on("error", (error) => {
        aborted = true;
        reject(new UploadError(`The upload "${info.filename}" was interrupted. ${error.message}`));
      });
      stream.on("end", () => {
        files.push({
          field: name,
          filename: path.basename(info.filename || "upload.pdf"),
          mimeType: info.mimeType || "",
          buffer: Buffer.concat(chunks),
          truncated
        });
      });
    });

    busboy.on("filesLimit", () => {
      aborted = true;
      reject(new UploadError(`Too many files. Upload at most ${maxFiles} at once.`, 413));
    });

    busboy.on("error", () => {
      aborted = true;
      reject(new UploadError("The upload form could not be parsed."));
    });

    busboy.on("close", () => {
      if (aborted) return;
      if (files.some((file) => file.truncated)) {
        reject(
          new UploadError(
            `One file is larger than the ${Math.round(maxFileBytes / 1024 / 1024)} MB limit.`,
            413
          )
        );
        return;
      }
      resolve({ fields, files });
    });

    req.pipe(busboy);
  });
}
