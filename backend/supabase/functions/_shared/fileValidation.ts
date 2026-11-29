// Server-side file validation for community attachments (pure; shared by the
// Edge Function and Node tests).
//
// No malware scanner is configured, so the supported-file policy is limited:
//   * PNG, JPEG, WebP and GIF images, verified by magic bytes
//   * PDF documents, verified by magic bytes and rejected when they contain
//     active content markers (JavaScript, launch actions, embedded files, forms)
//   * 5 MB maximum; the declared type must match the detected type
// Files are only served through short-lived signed URLs; images render via
// <img>, PDFs are downloaded, and nothing is executed or inlined as HTML.

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const SUPPORTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'] as const;
export type SupportedType = (typeof SUPPORTED_TYPES)[number];

export interface ValidationResult {
  ok: boolean;
  detectedType: SupportedType | null;
  reason?: string;
}

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, i) => bytes[offset + i] === value);

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

export function detectType(bytes: Uint8Array): SupportedType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

// Active-content markers that a conservative policy refuses without scanning.
const PDF_ACTIVE_CONTENT = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/EmbeddedFile\b/, /\/OpenAction\b/, /\/AA\b/, /\/RichMedia\b/, /\/XFA\b/, /\/AcroForm\b/];

export function validateAttachment(bytes: Uint8Array, declaredType: string, declaredSize: number): ValidationResult {
  if (bytes.byteLength === 0) return { ok: false, detectedType: null, reason: 'empty_file' };
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return { ok: false, detectedType: null, reason: 'too_large' };
  if (declaredSize && Math.abs(bytes.byteLength - declaredSize) > 0) {
    return { ok: false, detectedType: null, reason: 'size_mismatch' };
  }
  const detected = detectType(bytes);
  if (!detected) return { ok: false, detectedType: null, reason: 'unsupported_type' };
  if (detected !== declaredType) return { ok: false, detectedType: detected, reason: 'type_mismatch' };
  if (detected === 'application/pdf') {
    // latin1 decoding keeps byte offsets and exposes PDF name tokens.
    const text = new TextDecoder('latin1').decode(bytes);
    if (PDF_ACTIVE_CONTENT.some((pattern) => pattern.test(text))) {
      return { ok: false, detectedType: detected, reason: 'pdf_active_content' };
    }
  }
  return { ok: true, detectedType: detected };
}
