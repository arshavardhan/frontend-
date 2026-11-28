import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateAttachment, detectType } from '../functions/_shared/fileValidation.ts';

const bytes = (...parts) => {
  const chunks = parts.map((p) => (typeof p === 'string' ? new TextEncoder().encode(p) : Uint8Array.from(p)));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
};

const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'rest');
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], 'rest');
const GIF = bytes('GIF89a....');
const WEBP = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ');
const PDF = bytes('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');

describe('attachment validation (server-side)', () => {
  it('detects supported types by magic bytes', () => {
    assert.equal(detectType(PNG), 'image/png');
    assert.equal(detectType(JPEG), 'image/jpeg');
    assert.equal(detectType(GIF), 'image/gif');
    assert.equal(detectType(WEBP), 'image/webp');
    assert.equal(detectType(PDF), 'application/pdf');
    assert.equal(detectType(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
    assert.equal(detectType(bytes('<html><script>')), null);
  });

  it('accepts matching files and rejects type spoofing, size mismatch and oversize', () => {
    assert.deepEqual(validateAttachment(PNG, 'image/png', PNG.length), { ok: true, detectedType: 'image/png' });
    assert.equal(validateAttachment(bytes('<script>alert(1)</script>'), 'image/png', 25).reason, 'unsupported_type');
    assert.equal(validateAttachment(PDF, 'image/png', PDF.length).reason, 'type_mismatch');
    assert.equal(validateAttachment(PNG, 'image/png', PNG.length + 1).reason, 'size_mismatch');
    assert.equal(validateAttachment(new Uint8Array(5 * 1024 * 1024 + 1), 'image/png', 0).reason, 'too_large');
    assert.equal(validateAttachment(new Uint8Array(0), 'image/png', 0).reason, 'empty_file');
  });

  it('rejects PDFs with active content under the no-scanner policy', () => {
    assert.equal(validateAttachment(PDF, 'application/pdf', PDF.length).ok, true);
    for (const marker of ['/JavaScript', '/JS (app.alert(1))', '/Launch', '/EmbeddedFile', '/OpenAction', '/AcroForm']) {
      const evil = bytes(`%PDF-1.7\n1 0 obj << ${marker} >> endobj`);
      assert.equal(validateAttachment(evil, 'application/pdf', evil.length).reason, 'pdf_active_content', marker);
    }
  });
});
