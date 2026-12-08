import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'node:stream';
import type { Config } from '../config.js';
export interface Storage {
  put(key: string, bytes: Buffer, mime: string): Promise<void>;
  read(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
}
export function privateBucket(c: Config): Storage {
  const s = new S3Client({
    region: c.S3_REGION,
    endpoint: c.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: c.S3_ACCESS_KEY, secretAccessKey: c.S3_SECRET_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  const Bucket = c.S3_BUCKET;
  return {
    async put(Key, Body, ContentType) {
      await s.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
    },
    async read(Key) {
      const url = await getSignedUrl(s, new GetObjectCommand({ Bucket, Key }), { expiresIn: 45 });
      const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
      if (!r.ok || !r.body) throw Error('Private storage read failed');
      return Readable.fromWeb(r.body as import('node:stream/web').ReadableStream<Uint8Array>);
    },
    async remove(Key) {
      await s.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
