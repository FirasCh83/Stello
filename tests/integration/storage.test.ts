import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { parseConfig } from '../../server/src/config.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { verifyPrivateStorage } from '../../server/src/providers/storage-privacy.js';
describe('startup privacy gate', () => {
  it('verifies signed reads and anonymous denial against the private S3 bucket', async () => {
    const c = parseConfig(process.env);
    await expect(verifyPrivateStorage(c, privateBucket(c))).resolves.toBeUndefined();
  });
  it('refuses a publicly readable endpoint and cleans its own canary', async () => {
    const server = createServer((_q, s) => s.end('public'));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error('No address');
    let removed = false;
    try {
      const c = { ...parseConfig(process.env), S3_ENDPOINT: `http://127.0.0.1:${addr.port}` };
      await expect(
        verifyPrivateStorage(c, {
          async put() {},
          async read() {
            return Readable.from(['STELLO privacy check']);
          },
          async remove() {
            removed = true;
          },
        }),
      ).rejects.toThrow('privacy');
      expect(removed).toBe(true);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  });
});
