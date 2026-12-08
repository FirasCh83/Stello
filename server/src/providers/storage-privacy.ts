import { randomUUID } from 'node:crypto';
import type { Config } from '../config.js';
import type { Storage } from './storage.js';

/** Fail closed on a public/misconfigured endpoint without testing against any creator's real file. */
export async function verifyPrivateStorage(c: Config, storage: Storage) {
  const key = `probe/${randomUUID()}`;
  await storage.put(key, Buffer.from('STELLO privacy check'), 'text/plain');
  try {
    const stream = await storage.read(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    if (Buffer.concat(chunks).toString() !== 'STELLO privacy check')
      throw Error('Private storage read failed');
    const request = await fetch(`${c.S3_ENDPOINT.replace(/\/$/, '')}/${c.S3_BUCKET}/${key}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    await request.body?.cancel();
    if (![401, 403, 404].includes(request.status)) throw Error('Bucket privacy check failed');
  } finally {
    await storage.remove(key);
  }
}
