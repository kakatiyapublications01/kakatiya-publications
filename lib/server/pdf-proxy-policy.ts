/**
 * URL and response policy for the PDF proxy.
 *
 * Pure module (no Next.js/Firebase imports) so it can be unit-tested directly.
 * The proxy exists only to stream this project's Firebase Storage PDFs to the
 * reader; it must never become a general-purpose fetcher.
 */

export const ALLOWED_PDF_HOSTS: readonly string[] = [
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
];

export const ALLOWED_PDF_CONTENT_TYPES: readonly string[] = [
  "application/pdf",
  "application/octet-stream",
  "binary/octet-stream",
];

export const MAX_PDF_BYTES = 50 * 1024 * 1024; // keep in sync with storage.rules
export const MAX_URL_LENGTH = 4096;

/**
 * Redirects are never followed: a 3xx is treated as an error so an
 * allowlisted host cannot bounce the server to an internal address.
 */
export const PDF_FETCH_INIT = { redirect: "manual" as const };

export type PdfUrlResult =
  | { ok: true; url: URL }
  | { ok: false; error: string };

/**
 * Extracts the storage bucket an allowlisted URL points at.
 *
 * Download URLs produced by `getDownloadURL()` use
 *   https://firebasestorage.googleapis.com/v0/b/<bucket>/o/<object>
 * and the GCS form is
 *   https://storage.googleapis.com/<bucket>/<object>
 */
export function bucketFromPdfUrl(url: URL): string | null {
  if (url.hostname === "firebasestorage.googleapis.com") {
    const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/.+/);
    return match ? safeDecode(match[1]) : null;
  }

  if (url.hostname === "storage.googleapis.com") {
    const match = url.pathname.match(/^\/([^/]+)\/.+/);
    return match ? safeDecode(match[1]) : null;
  }

  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Validates a proxy target against the project's single storage bucket.
 *
 * `expectedBucket` is required: when it is absent or empty the request is
 * rejected rather than falling back to "any bucket", so a misconfigured
 * deployment fails closed.
 */
export function parsePdfProxyUrl(
  raw: string | null,
  expectedBucket?: string | null
): PdfUrlResult {
  if (!raw) {
    return { ok: false, error: "Missing 'url' parameter." };
  }
  if (raw.length > MAX_URL_LENGTH) {
    return { ok: false, error: "URL is too long." };
  }

  const bucket = (expectedBucket ?? "").trim();
  if (!bucket) {
    return { ok: false, error: "Storage bucket is not configured." };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "Invalid URL." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS URLs are allowed." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "URLs with credentials are not allowed." };
  }
  if (!ALLOWED_PDF_HOSTS.includes(url.hostname)) {
    return { ok: false, error: "Host is not allowed." };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, error: "Port is not allowed." };
  }

  const urlBucket = bucketFromPdfUrl(url);
  if (!urlBucket) {
    return { ok: false, error: "URL does not reference a storage object." };
  }
  if (urlBucket !== bucket) {
    return { ok: false, error: "Bucket is not allowed." };
  }

  return { ok: true, url };
}

export function normalizePdfContentType(
  value: string | null | undefined
): string | null {
  const type = (value ?? "").split(";")[0].trim().toLowerCase();
  return ALLOWED_PDF_CONTENT_TYPES.includes(type) ? type : null;
}
