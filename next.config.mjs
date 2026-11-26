import { copyOcrAssets } from "./scripts/copy-ocr-assets.mjs";

// Serve the OCR worker and WebAssembly core from /ocr instead of a CDN. This
// runs for `next dev`, `next build` and `next start`, however they're launched.
try {
  copyOcrAssets();
} catch (err) {
  console.warn(`[noticepilot] Could not copy the OCR files: ${err instanceof Error ? err.message : err}`);
}

const isDev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy. Everything is served by NoticePilot itself; the
 * only outside origin is the Tesseract language data host, which the OCR
 * worker downloads `.traineddata` files from (they're cached after first use).
 * Next.js injects inline bootstrap scripts, hence 'unsafe-inline' for scripts;
 * 'wasm-unsafe-eval' lets the OCR engine compile its WebAssembly. Development
 * also needs eval and a websocket for hot reloading.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://tessdata.projectnaptha.com${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // pdfjs-dist ships large worker bundles; ensure they are treated as static assets.
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      canvas: false,
      encoding: false,
    };
    return config;
  },
};

export default nextConfig;
