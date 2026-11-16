import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PDF_BYTES,
  PDF_FETCH_INIT,
  bucketFromPdfUrl,
  normalizePdfContentType,
  parsePdfProxyUrl,
} from "../lib/server/pdf-proxy-policy.ts";

const BUCKET = "kakatiyapublications-7c846.firebasestorage.app";

const STORAGE_PDF = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/magazines%2Fpdfs%2Fissue.pdf?alt=media`;

/** Calls the policy with the project bucket, as the route handler does. */
const parse = (url, bucket = BUCKET) => parsePdfProxyUrl(url, bucket);

test("accepts an HTTPS Firebase Storage PDF URL for the project bucket", () => {
  const result = parse(STORAGE_PDF);
  assert.equal(result.ok, true);
  assert.equal(result.url.hostname, "firebasestorage.googleapis.com");
});

test("accepts the storage.googleapis.com form of the same bucket", () => {
  const result = parse(`https://storage.googleapis.com/${BUCKET}/magazines/a.pdf`);
  assert.equal(result.ok, true);
});

test("rejects non-HTTPS schemes", () => {
  for (const url of [
    "http://firebasestorage.googleapis.com/v0/b/bucket/o/a.pdf",
    "file:///etc/passwd",
    "ftp://firebasestorage.googleapis.com/a.pdf",
    "javascript:alert(1)",
    "data:application/pdf;base64,AAAA",
  ]) {
    assert.equal(parse(url).ok, false, url);
  }
});

test("rejects internal and arbitrary hosts (SSRF)", () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://169.254.169.254/computeMetadata/v1/",
    "https://localhost:3000/api/visitors",
    "https://evil.example.com/file.pdf",
    "https://firebasestorage.googleapis.com.evil.example.com/a.pdf",
  ]) {
    assert.equal(parse(url).ok, false, url);
  }
});

test("rejects credentials and non-standard ports", () => {
  assert.equal(
    parse("https://user:pass@firebasestorage.googleapis.com/a.pdf").ok,
    false
  );
  assert.equal(
    parse("https://firebasestorage.googleapis.com:8443/a.pdf").ok,
    false
  );
});

test("rejects missing, invalid, and oversized URLs", () => {
  assert.equal(parse(null).ok, false);
  assert.equal(parse("not a url").ok, false);
  assert.equal(parse(`https://firebasestorage.googleapis.com/${"a".repeat(5000)}`).ok, false);
});

test("pins the proxy to the single project bucket", () => {
  const otherBucket = `https://firebasestorage.googleapis.com/v0/b/some-other-project.firebasestorage.app/o/a.pdf`;
  const result = parse(otherBucket);
  assert.equal(result.ok, false);
  assert.match(result.error, /bucket/i);

  const gcsOther = parse("https://storage.googleapis.com/attacker-bucket/a.pdf");
  assert.equal(gcsOther.ok, false);
});

test("fails closed when the expected bucket is not configured", () => {
  for (const bucket of [undefined, null, "", "   "]) {
    const result = parsePdfProxyUrl(STORAGE_PDF, bucket);
    assert.equal(result.ok, false);
    assert.match(result.error, /bucket/i);
  }
});

test("rejects allowlisted URLs that do not address a storage object", () => {
  assert.equal(parse("https://firebasestorage.googleapis.com/").ok, false);
  assert.equal(parse(`https://firebasestorage.googleapis.com/v0/b/${BUCKET}/`).ok, false);
  assert.equal(parse("https://storage.googleapis.com/").ok, false);
});

test("bucketFromPdfUrl reads both supported URL shapes", () => {
  assert.equal(bucketFromPdfUrl(new URL(STORAGE_PDF)), BUCKET);
  assert.equal(
    bucketFromPdfUrl(new URL(`https://storage.googleapis.com/${BUCKET}/a.pdf`)),
    BUCKET
  );
});

test("redirects are never followed", () => {
  assert.equal(PDF_FETCH_INIT.redirect, "manual");
});

test("only PDF-compatible content types are accepted", () => {
  assert.equal(normalizePdfContentType("application/pdf"), "application/pdf");
  assert.equal(normalizePdfContentType("application/pdf; charset=binary"), "application/pdf");
  assert.equal(normalizePdfContentType("application/octet-stream"), "application/octet-stream");
  assert.equal(normalizePdfContentType("text/html"), null);
  assert.equal(normalizePdfContentType("image/svg+xml"), null);
  assert.equal(normalizePdfContentType(null), null);
});

test("response size limit is 50 MB", () => {
  assert.equal(MAX_PDF_BYTES, 50 * 1024 * 1024);
});
