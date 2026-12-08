import { connect } from 'node:net';
import sharp from 'sharp';
import { extname } from 'node:path';
import { HttpError } from '../lib.js';
import type { Config } from '../config.js';
export const maxUpload = 12 * 1024 * 1024;
export function inspectFile(name: string, b: Buffer) {
  const ext = extname(name).toLowerCase();
  if (!b.length || b.length > maxUpload) throw new HttpError(422, 'Empty or oversized file');
  const zip = b.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
  let mime = '';
  if (
    ext === '.pdf' &&
    b.subarray(0, 5).toString() === '%PDF-' &&
    b.subarray(-1024).includes(Buffer.from('%%EOF'))
  )
    mime = 'application/pdf';
  if (ext === '.zip' && zip && b.includes(Buffer.from([80, 75, 5, 6]))) mime = 'application/zip';
  if (ext === '.epub' && zip && b.subarray(30, 58).toString() === 'mimetypeapplication/epub+zip')
    mime = 'application/epub+zip';
  if (['.txt', '.csv'].includes(ext)) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(b);
      if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
        mime = ext === '.txt' ? 'text/plain' : 'text/csv';
    } catch {
      /* invalid UTF-8 */
    }
  }
  if (!mime) throw new HttpError(422, 'Use a valid PDF, EPUB, ZIP, UTF-8 TXT or CSV file');
  return {
    mime,
    filename: (name.split(/[/\\]/).pop() || 'resource').replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(-100),
  };
}
export async function image(bytes: Buffer) {
  try {
    const raster =
      bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
      (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP');
    if (!raster) throw Error('Unsupported image');
    const p = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
    const meta = await p.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format || '')) throw Error();
    return await p
      .rotate()
      .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new HttpError(422, 'Use a valid JPEG, PNG or WebP image (up to 16 megapixels)');
  }
}
export async function scan(c: Config, b: Buffer): Promise<boolean> {
  if (c.SCAN_MODE === 'development-unscanned' && c.NODE_ENV !== 'production') return false;
  return new Promise((resolve, reject) => {
    const s = connect(c.CLAMD_PORT, c.CLAMD_HOST);
    let result = '';
    const stop = () => {
      s.destroy();
      reject(new HttpError(503, 'File scanner unavailable. Try again later.'));
    };
    s.setTimeout(20000, stop);
    s.on('error', stop);
    s.on('data', (d) => {
      result += d.toString();
      if (result.length > 8192) stop();
    });
    s.on('end', () => {
      if (/^stream: OK\x00?$/.test(result.trim())) resolve(true);
      else
        reject(
          new HttpError(
            result.includes('FOUND') ? 422 : 503,
            result.includes('FOUND') ? 'File rejected by scanner' : 'File scan did not complete',
          ),
        );
    });
    s.on('connect', () => {
      s.write('zINSTREAM\0');
      for (let i = 0; i < b.length; i += 65536) {
        const chunk = b.subarray(i, i + 65536);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        s.write(len);
        s.write(chunk);
      }
      s.write(Buffer.alloc(4));
    });
  });
}
