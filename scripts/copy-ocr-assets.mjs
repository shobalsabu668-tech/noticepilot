// Copies the Tesseract OCR worker and WebAssembly core into public/ocr so they
// are served by NoticePilot itself instead of a third-party CDN.
//
// next.config.mjs calls copyOcrAssets(), so this runs for `next dev`,
// `next build` and `next start` however they are launched. It can also be run
// directly: `node scripts/copy-ocr-assets.mjs`. The files are generated, so
// public/ocr is git-ignored.
//
// Only the LSTM cores are copied: NoticePilot runs Tesseract with the LSTM
// engine only, and the worker picks the SIMD build when the browser supports it.

import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function copyOcrAssets() {
  const require = createRequire(path.join(root, "package.json"));
  const tesseractDir = path.dirname(require.resolve("tesseract.js/package.json"));
  const coreDir = path.dirname(
    createRequire(path.join(tesseractDir, "package.json")).resolve("tesseract.js-core/package.json"),
  );

  const out = path.join(root, "public", "ocr");
  mkdirSync(path.join(out, "core"), { recursive: true });

  const files = [
    [path.join(tesseractDir, "dist", "worker.min.js"), path.join(out, "worker.min.js")],
    [path.join(coreDir, "tesseract-core-lstm.wasm.js"), path.join(out, "core", "tesseract-core-lstm.wasm.js")],
    [path.join(coreDir, "tesseract-core-simd-lstm.wasm.js"), path.join(out, "core", "tesseract-core-simd-lstm.wasm.js")],
  ];

  // The pdf.js worker, from the same pdfjs-dist version the app bundles (they
  // must match). Importing it with "?url" bundled the worker's code instead of
  // giving its URL, so pdf.js rejected it ("Invalid workerSrc type").
  const pdfjsDir = path.dirname(require.resolve("pdfjs-dist/package.json"));
  mkdirSync(path.join(root, "public", "pdfjs"), { recursive: true });
  files.push([
    path.join(pdfjsDir, "build", "pdf.worker.min.mjs"),
    path.join(root, "public", "pdfjs", "pdf.worker.min.mjs"),
  ]);

  for (const [from, to] of files) {
    if (!existsSync(from)) throw new Error(`copy-ocr-assets: missing ${from}. Run the install again.`);
    if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  copyOcrAssets();
  console.log("copy-ocr-assets: OCR worker and core are in public/ocr");
}
