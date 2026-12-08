import { createServer } from 'node:net';
import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { parseConfig, type Config } from '../../server/src/config.js';
import { image, scan, inspectFile } from '../../server/src/providers/file-policy.js';
const base = {
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://studio.example.test',
  DATABASE_URL: 'postgresql://localhost/db',
  APP_KEY: 'a'.repeat(64),
  S3_ENDPOINT: 'https://bucket.example.test',
  S3_BUCKET: 'private',
  S3_ACCESS_KEY: 'unit',
  S3_SECRET_KEY: 'unit',
  SMTP_HOST: 'localhost',
  SMTP_FROM: 'studio@example.test',
};
async function scanner(reply: string) {
  const srv = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => socket.end(reply));
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw Error();
  return { port: addr.port, close: () => new Promise<void>((ok) => srv.close(() => ok())) };
}
describe('private upload policy', () => {
  it('refuses insecure production configuration and accidental payment enablement', () => {
    for (const patch of [
      { SCAN_MODE: 'development-unscanned' },
      { APP_ORIGIN: 'http://local.test' },
      { S3_ENDPOINT: 'http://bucket.test' },
      { PAYMENTS: 'live' },
    ])
      expect(() => parseConfig({ ...base, ...patch })).toThrow();
  });
  it('only accepts a clean scanner verdict, rejects unavailable/unknown/flagged scans', async () => {
    for (const [reply, clean] of [
      ['stream: OK\0', true],
      ['stream: test-label FOUND\0', false],
      ['UNKNOWN\0', false],
    ] as const) {
      const s = await scanner(reply);
      const c: Config = { ...parseConfig(base), CLAMD_HOST: '127.0.0.1', CLAMD_PORT: s.port };
      try {
        if (clean) await expect(scan(c, Buffer.from('harmless test document'))).resolves.toBe(true);
        else await expect(scan(c, Buffer.from('harmless test document'))).rejects.toThrow();
      } finally {
        await s.close();
      }
      await expect(scan(c, Buffer.from('document'))).rejects.toThrow('unavailable');
    }
  });
  it('decodes and re-encodes allowed images; refuses markup and invalid text', async () => {
    const src = await sharp({ create: { width: 5, height: 5, channels: 3, background: '#425' } })
      .png()
      .toBuffer();
    expect((await sharp(await image(src)).metadata()).format).toBe('webp');
    await expect(image(Buffer.from('<svg/>'))).rejects.toThrow();
    expect(() => inspectFile('x.csv', Buffer.from([250, 0]))).toThrow();
  });
});
