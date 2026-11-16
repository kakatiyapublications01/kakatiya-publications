import { NextRequest, NextResponse } from "next/server";
import {
  MAX_PDF_BYTES,
  PDF_FETCH_INIT,
  normalizePdfContentType,
  parsePdfProxyUrl,
} from "@/lib/server/pdf-proxy-policy";

// The proxy is pinned to this project's single storage bucket. If the env var
// is missing the policy rejects every request rather than allowing any bucket.
const STORAGE_BUCKET = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;

// Same-origin only: no CORS headers are exposed.
const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
};

function errorResponse(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status, headers: BASE_HEADERS });
}

async function readAtMost(
  response: Response,
  maxBytes: number
): Promise<ArrayBuffer | null> {
  if (!response.body) return new ArrayBuffer(0);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return out.buffer as ArrayBuffer;
}

export async function HEAD(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const parsed = parsePdfProxyUrl(searchParams.get("url"), STORAGE_BUCKET);

  if (!parsed.ok) {
    return new NextResponse(null, { status: 400, headers: BASE_HEADERS });
  }

  try {
    const response = await fetch(parsed.url.toString(), {
      method: "HEAD",
      ...PDF_FETCH_INIT,
    });

    if (response.status < 200 || response.status >= 300) {
      return new NextResponse(null, { status: 502, headers: BASE_HEADERS });
    }

    const contentType = response.headers.get("content-type");
    if (contentType && !normalizePdfContentType(contentType)) {
      return new NextResponse(null, { status: 502, headers: BASE_HEADERS });
    }

    const headers = new Headers({
      ...BASE_HEADERS,
      "Content-Type": "application/pdf",
      "Accept-Ranges": "bytes",
    });

    const contentLength = response.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);

    return new NextResponse(null, { status: 200, headers });
  } catch (err) {
    console.error("[pdf-proxy] HEAD failed:", err instanceof Error ? err.message : err);
    return new NextResponse(null, { status: 502, headers: BASE_HEADERS });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const parsed = parsePdfProxyUrl(searchParams.get("url"), STORAGE_BUCKET);

  if (!parsed.ok) {
    return errorResponse(parsed.error, 400);
  }

  try {
    const rangeHeader = request.headers.get("range");
    const fetchHeaders: Record<string, string> = {
      Accept: "application/pdf,application/octet-stream",
    };
    if (rangeHeader) {
      fetchHeaders.Range = rangeHeader;
    }

    const response = await fetch(parsed.url.toString(), {
      headers: fetchHeaders,
      ...PDF_FETCH_INIT,
    });

    // Reject redirects: a 3xx is not a PDF and must not be followed.
    if (response.status !== 200 && response.status !== 206) {
      return errorResponse(`Upstream returned HTTP ${response.status}.`, 502);
    }

    const contentType = normalizePdfContentType(
      response.headers.get("content-type")
    );
    if (!contentType) {
      return errorResponse("Upstream content type is not a PDF.", 502);
    }

    const declaredLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PDF_BYTES) {
      return errorResponse("Document is too large.", 413);
    }

    const body = await readAtMost(response, MAX_PDF_BYTES);
    if (body === null) {
      return errorResponse("Document is too large.", 413);
    }

    const headers = new Headers({
      ...BASE_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Length": body.byteLength.toString(),
      "Accept-Ranges": "bytes",
      "Content-Disposition": 'inline; filename="document.pdf"',
    });

    if (response.status === 206) {
      const contentRange = response.headers.get("content-range");
      if (contentRange) headers.set("Content-Range", contentRange);
    }

    return new NextResponse(body, {
      status: response.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err) {
    console.error("[pdf-proxy] GET failed:", err instanceof Error ? err.message : err);
    return errorResponse("Failed to fetch the document.", 502);
  }
}
