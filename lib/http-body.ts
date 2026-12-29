export const MAX_BODY_BYTES = 32768;

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

export type BoundedJsonResult =
  | { readonly ok: true; readonly body: unknown }
  | {
      readonly ok: false;
      readonly status: 400 | 413 | 415;
      readonly code: string;
      readonly message: string;
    };

export async function readBoundedJsonBody(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<BoundedJsonResult> {
  const contentType = request.headers.get('content-type') ?? '';
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mediaType !== 'application/json') {
    return {
      ok: false,
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Expected Content-Type: application/json.',
    };
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const trimmedLength = contentLengthHeader.trim();
    if (!/^\d+$/.test(trimmedLength)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CONTENT_LENGTH',
        message: 'Invalid Content-Length header.',
      };
    }
    const declaredLength = Number(trimmedLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request body exceeds ${Math.round(maxBytes / 1024)} KiB limit.`,
      };
    }
  }

  let text = '';
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          return {
            ok: false,
            status: 413,
            code: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds ${Math.round(maxBytes / 1024)} KiB limit.`,
          };
        }
        chunks.push(value);
      }
    } catch {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_BODY',
        message: 'Failed to read request body stream.',
      };
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    try {
      text = UTF8_DECODER.decode(combined);
    } catch {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_UTF8',
        message: 'Request body must be valid UTF-8.',
      };
    }
  }

  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      message: 'Request body is not valid JSON.',
    };
  }
}
